"""Independent binary64 geometry oracle. Print one JSON array on stdout."""

import json
import sys
from dataclasses import dataclass
from decimal import Decimal, localcontext
from fractions import Fraction
from math import inf, isfinite, isqrt

from synthetic import CC, DEFAULT, LC, LL, ORIENT, cases


def binary64(value):
    """Fraction -> nearest binary64, including subnormals and ties to even."""
    try:
        return float(value)
    except OverflowError:
        return -inf if value < 0 else inf


@dataclass(frozen=True)
class Root:
    """base + factor * sqrt(square), all three components rational."""

    base: Fraction
    factor: Fraction = Fraction(0)
    square: Fraction = Fraction(0)

    def affine(self, origin, scale):
        return Root(origin + scale * self.base, scale * self.factor, self.square)

    def bounds(self):
        if not self.factor or not self.square:
            yield self.base, self.base
            return
        # sqrt(p/q) = sqrt(p*q)/q. Decimal sees an exact integer, even
        # when p/q has no terminating decimal representation.
        n = self.square.numerator * self.square.denominator
        k = Fraction(self.factor, self.square.denominator)
        r = isqrt(n)
        if r*r == n:
            # Rational roots can land exactly on a domain edge or a midpoint.
            value = self.base + k*r
            yield value, value
            return
        # Decimal.sqrt is correctly rounded. Enclose it by its neighbours
        # and do the entire affine transform in Fraction, without losing
        # cancellation tails. An irrational cannot equal a rational edge.
        digits = 40
        while True:
            with localcontext() as context:
                context.prec = digits
                root = Decimal(n).sqrt()
                lo, hi = Fraction(root.next_minus()), Fraction(root.next_plus())
            if k < 0:
                lo, hi = hi, lo
            yield self.base + k*lo, self.base + k*hi
            digits *= 2

    def compare(self, limit):
        for lo, hi in self.bounds():
            if hi < limit:
                return -1
            if lo > limit:
                return 1
            if lo == hi:
                return 0

    def __float__(self):
        for lo, hi in self.bounds():
            a, b = binary64(lo), binary64(hi)
            if a.hex() == b.hex():  # also distinguish the signs of underflow
                return a


@dataclass(frozen=True)
class Tolerance:
    absolute: Fraction
    relative: Fraction

    @property
    def margin(self):
        return max(self.absolute, self.relative)

    def epsilon2(self, scale2):
        return max(self.margin**2, self.relative**2 * scale2)

    def gap_limit(self, p, q):
        return max(self.absolute, self.relative * max(1, abs(p), abs(q)))

    def includes(self, t, mode):
        # Solve -distanceFor(t) <= t <= 1 + distanceFor(t) exactly.
        if mode == "line" or self.relative >= 1:
            return True
        if t.compare(-self.margin) < 0:
            return False
        upper = max(1 + self.absolute, 1 / (1 - self.relative))
        return mode == "ray" or t.compare(upper) <= 0


def sub(p, q):
    return p[0] - q[0], p[1] - q[1]


def dot(u, v):
    return u[0]*v[0] + u[1]*v[1]


def cross(u, v):
    return u[0]*v[1] - u[1]*v[0]


def norm2(v):
    return dot(v, v)


def position(p, v, t):
    return p[0] + v[0]*t, p[1] + v[1]*t


def root_position(p, v, t):
    return t.affine(p[0], v[0]), t.affine(p[1], v[1])


def intersection(points=(), a=(), b=(), *, overlap=False, infinite=False):
    points = [[binary64(x), binary64(y)] for x, y in points]
    a, b = list(map(binary64, a)), list(map(binary64, b))
    if (not all(isfinite(x) for p in points for x in p)
            or not all(map(isfinite, a + b))
            or (len(points) == 2 and points[0] == points[1])):
        return {"error": "UnrepresentableIntersection"}
    kind = "overlap" if overlap or infinite else "point" if points else "none"
    result = dict(kind=kind, points=points, parametersA=a, parametersB=b)
    if infinite:
        result["infinite"] = True
    return result


def orientation(a, b, c, *, tol):
    u, v = sub(b, a), sub(c, a)
    area = cross(u, v)
    if area**2 <= tol.epsilon2(norm2(u) * norm2(v)):
        return 0
    return 1 if area > 0 else -1


def line_line(a, b, c, d, *, tol, modeA="segment", modeB="segment"):
    u, v, w = sub(b, a), sub(d, c), sub(c, a)
    if min(norm2(u), norm2(v)) <= tol.margin:
        return {"error": "DegenerateDirection"}
    det = cross(u, v)
    if det**2 > tol.epsilon2(norm2(u) * norm2(v)):
        t, s = cross(w, v) / det, cross(w, u) / det
        if tol.includes(Root(t), modeA) and tol.includes(Root(s), modeB):
            return intersection([position(a, u, t)], [t], [s])
        return intersection()

    def aligned(p, origin, axis):
        r = sub(p, origin)
        return cross(r, axis)**2 <= tol.epsilon2(norm2(axis) * max(1, norm2(r)))

    # Projection requires both offsets to pass at all four endpoint pairs,
    # even when neither operand is a segment.
    if not all(aligned(p, q, u) and aligned(q, p, v) for p in (c, d) for q in (a, b)):
        if not det:
            return intersection()
        # Signed areas must certify a crossing on at least one defining
        # span and on every segment. Never extend both near-parallel spans.
        a0, a1 = (cross(v, sub(p, c)) for p in (a, b))
        b0, b1 = (cross(u, sub(p, a)) for p in (c, d))
        in_a, in_b = a0*a1 <= 0, b0*b1 <= 0
        if not in_a and not in_b:
            return intersection()
        if (modeA == "segment" and not in_a) or (modeB == "segment" and not in_b):
            return intersection()
        t, s = a0 / (a0 - a1), b0 / (b0 - b1)
        if not tol.includes(Root(t), modeA) or not tol.includes(Root(s), modeB):
            return intersection()
        return intersection([position(c, v, s)], [t], [s])

    axis = 0 if abs(u[0]) >= abs(u[1]) else 1
    rays = modeA == modeB == "ray"
    if rays:
        # Use the better of the two common projections. Break ties toward x.
        axis = max((i for i in (0, 1) if u[i]), key=lambda i: abs(u[i] * v[i]))
    # Independently project both domains into A's parameter space, then
    # intersect as closed intervals. Only genuinely unbounded results have
    # no finite pair of endpoints.
    def interval(start, end, mode):
        if mode == "segment" or start == end:
            return min(start, end), max(start, end)
        if mode == "line":
            return -inf, inf
        return (start, inf) if end > start else (-inf, start)

    j = 0 if abs(v[0]) >= abs(v[1]) else 1
    if "segment" in (modeA, modeB) and j != axis:
        # Independently compare B's projection in world coordinates, even
        # if the primary intervals overlap. Only nonconstant spans invert.
        a_lo, a_hi = interval(a[j], b[j], modeA)
        b_lo, b_hi = interval(c[j], d[j], modeB)
        left, right = max(a_lo, b_lo), min(a_hi, b_hi)
        if left > right:
            for origin, step in ((a[j], u[j]), (c[j], v[j])):
                extent = max(abs(left - origin), abs(right - origin))
                if step and left - right > max(tol.margin * abs(step), tol.relative * extent):
                    return intersection()

    la, ha = interval(Fraction(0), Fraction(1), modeA)
    lb, hb = interval(w[axis]/u[axis], (d[axis]-a[axis])/u[axis], modeB)
    lo, hi = max(la, lb), min(ha, hb)
    if lo == -inf or hi == inf:
        return intersection(infinite=True)
    eps = tol.margin if hi > lo else tol.gap_limit(lo, hi)
    if rays and v[axis]:
        # Check the same origin separation in B's own parameter units.
        step = abs(v[axis] / u[axis])
        other = (hi - lo) / step
        limit = tol.margin if other > 0 else max(tol.margin, tol.relative * abs(other))
        eps = min(eps, limit * step)
    if lo > hi + eps:
        return intersection()
    if lo > hi and v[axis] != 0 and "segment" in (modeA, modeB):
        # A constant projection of B has no inverse and keeps A's test.
        # Otherwise use both gap endpoints for B's relative limit.
        s0 = (u[axis]*lo - w[axis]) / v[axis]
        s1 = (u[axis]*hi - w[axis]) / v[axis]
        if abs(s1 - s0) > tol.gap_limit(s0, s1):
            return intersection()
    ts = [lo] if abs(hi - lo) <= eps else [lo, hi]
    return intersection([position(a, u, t) for t in ts], ts, overlap=len(ts) == 2)


def chord(midpoint, step2):
    if step2 == 0:
        return [Root(midpoint)]
    return [Root(midpoint, -1, step2), Root(midpoint, 1, step2)]


def line_circle(a, b, center, radius, *, tol, mode="segment"):
    v = sub(b, a)
    length2 = norm2(v)
    if length2 <= tol.margin:
        return {"error": "DegenerateDirection"}
    # Project onto the line, then apply Pythagoras in parameter space.
    mid = dot(sub(center, a), v) / length2
    foot = position(a, v, mid)
    height2 = radius**2 - norm2(sub(center, foot))
    if height2 < 0:
        return intersection()
    ts = [t for t in chord(mid, height2 / length2) if tol.includes(t, mode)]
    return intersection([root_position(a, v, t) for t in ts], ts)


def circle_circle(a, ra, b, rb, *, tol):
    v = sub(b, a)
    d2 = norm2(v)
    eps2 = tol.epsilon2(max(d2, ra**2, rb**2))
    if d2 <= eps2:
        if (ra - rb)**2 > eps2:
            return intersection()
        if not ra and not rb:
            return intersection([position(a, v, Fraction(1, 2))])
        if not ra or not rb:
            return intersection([a if not ra else b])
        return intersection(infinite=True)
    if (ra == 0) != (rb == 0):
        r2 = (ra or rb)**2
        # Here d² > eps², so d² + r² - eps² is positive. Square the
        # distance test |d-r| <= eps without approximating either root.
        if (d2 + r2 - eps2)**2 > 4*d2*r2:
            return intersection()
        # The imaginary half-chord has magnitude |d²-r²| / (2d).
        if (d2 - r2)**2 > 4*d2*eps2:
            return intersection()
        return intersection([a if not ra else b])
    # Intersect the radical axis with circle A. This remains exact even
    # when the squared radius and squared distance to the foot nearly cancel.
    along = (1 + (ra**2 - rb**2) / d2) / 2
    foot = position(a, v, along)
    height2 = ra**2 - norm2(sub(foot, a))
    if height2 < 0:
        boundary = ra + rb if d2 > (ra + rb)**2 else abs(ra - rb)
        gap2 = Root(d2 + boundary**2, -2 * boundary, d2)
        if -height2 > eps2 or gap2.compare(eps2) > 0:
            return intersection()
        height2 = Fraction(0)
    # SDK order: positive normal first, independent of the smaller radius.
    normal = -v[1], v[0]
    offsets = reversed(chord(Fraction(0), height2 / d2))
    return intersection([root_position(foot, normal, t) for t in offsets])


OPERATIONS = {ORIENT: orientation, LL: line_line, LC: line_circle, CC: circle_circle}


def expected(case):
    options = case["options"].copy()
    values = {**DEFAULT, **options.pop("tolerance", {})}
    if not all(isfinite(x) and x > 0 for x in values.values()):
        return {"error": "InvalidTolerance"}
    tol = Tolerance(Fraction(values["absolute"]), Fraction(values["relative"]))
    args = []
    for arg in case["args"]:
        if isinstance(arg, list):
            if not all(map(isfinite, arg)):
                return {"error": "NonFiniteCoordinate"}
            args.append(tuple(map(Fraction, arg)))
        elif not isfinite(arg) or arg < 0:
            return {"error": "InvalidRadius"}
        else:
            args.append(Fraction(arg))
    return OPERATIONS[case["op"]](*args, tol=tol, **options)


if __name__ == "__main__":
    records = [dict(case, expected=expected(case)) for case in cases()]
    json.dump(records, sys.stdout, allow_nan=False, separators=(",", ":"))
    print()
