"""Exact oracle for synthetic pairs (circle c, r) and (point p, radius zero).

Run python -B point_circles.py to emit one JSON array in first-seen order.
"""

import json
import math
import struct
import sys
from decimal import Context, Decimal, localcontext
from fractions import Fraction
from itertools import chain, product


MIN_POSITIVE = math.ulp(0.0)
MAX_FINITE = sys.float_info.max
DEFAULT_TOLERANCE = (1e-9, 1e-12)

# Binary64 points at scale 1, including the translation by (3, -2).
# The original sweep used (3 + 24*cos(t), -2 + 24*sin(t)) for
# t = 2*pi*(i + 0.173)/13, i = 0..12. Keep those rounded values so that
# libm differences cannot move a boundary by one ulp before scaling.
OBLIQUE_POINTS = (
    ("0x1.aea88ed9da482p+4", "0x1.215abf39fb400p-8"),
    ("0x1.73ec598b74434p+4", "0x1.5c746b9d245eep+3"),
    ("0x1.ddf6584098cbbp+3", "0x1.2d23d18283a77p+4"),
    ("0x1.f24ceeb964a36p+1", "0x1.5fbbee7d40cf8p+4"),
    ("-0x1.d6b76ba32acd8p+2", "0x1.3a6b607225694p+4"),
    ("-0x1.03b0d2dfedf60p+4", "0x1.8b7d0edc3412cp+3"),
    ("-0x1.4b36cdd92b626p+4", "0x1.c6ffb437a2e18p+0"),
    ("-0x1.3bdd334b5f63ap+4", "-0x1.356e05644816ep+3"),
    ("-0x1.b250798d8238cp+3", "-0x1.35c133c5f18cap+4"),
    ("-0x1.cda5d73fc2948p+1", "-0x1.912a0c8ce9602p+4"),
    ("0x1.f7d841e5b4eaap+2", "-0x1.9800b2eb2a7ddp+4"),
    ("0x1.23c4b4efe0bf8p+4", "-0x1.48b4195d22030p+4"),
    ("0x1.91bb2ed5e75eap+4", "-0x1.6addbea170da8p+3"),
)


def cmp(x, y):
    """Return -1, 0 or 1 for below, at or above the nominal boundary."""
    return (x > y) - (x < y)


def _distance2(c, p):
    return sum((Fraction(x) - Fraction(y))**2 for x, y in zip(c, p))


def _record(group, c, p, r, a, b):
    d2 = _distance2(c, p)
    r2 = Fraction(r)**2
    # Nominal epsilon = max(a, b * max(1, d, r)). All tests use exact squares.
    eps2 = max(Fraction(a)**2, Fraction(b)**2 * max(1, d2, r2))

    # |d - r| <= epsilon iff hi - lo - eps2 <= 2 * sqrt(lo * eps2).
    # A negative left side already passes strictly. Only square nonnegative sides.
    hi, lo = max(d2, r2), min(d2, r2)
    remainder = hi - lo - eps2
    gap = -1 if remainder < 0 else cmp(remainder**2, 4 * lo * eps2)

    # Distance to the radical axis: |d² - r²| / (2d) for d > 0.
    # Keep the cross-product comparison even for coincident centers.
    height = cmp((d2 - r2)**2, 4 * d2 * eps2)
    if d2 <= eps2:
        hit = r2 <= eps2
        tag = "central-hit" if hit else "central-miss"
    elif d2 == r2:
        hit = True
        tag = "exact"
    else:
        hit = gap <= 0 and height <= 0
        outer = d2 > r2
        tag = ("outer" if outer else "inner") + ("-hit" if hit else "-miss")
        # The ratio of axis distance to gap is (d + r) / (2d).
        assert hit == ((gap if outer else height) <= 0)
    return dict(group=group, c=c, p=p, r=r, a=a, b=b,
                hit=hit, tag=tag, gap=gap, height=height)


def _neighbors(x):
    for value in (math.nextafter(x, 0.0), x, math.nextafter(x, math.inf)):
        if 0 < value <= MAX_FINITE:
            yield value


def _sweep(group, c, p, r, a, b, *, relative=False):
    # Vary the active tolerance first, then the radius at nominal tolerance.
    for tol in _neighbors(b if relative else a):
        absolute, rel = (a, tol) if relative else (tol, b)
        yield group, c, p, r, absolute, rel
    for radius in _neighbors(r):
        yield group, c, p, radius, a, b


def _dyadic_cases():
    c = (0.0, 0.0)
    directions = ((1, 0, 1), (0, -1, 1), (-3, 4, 5), (4, -3, 5),
                  (-5, -12, 13), (7, 24, 25))
    for exponent in (-1074, -1070, -1022, -700, -233, -60, -1, 0, 35, 230, 600, 955, 1015):
        scale = math.ldexp(1.0, exponent)
        for x, y, length in directions:
            unit = length * scale
            p = (8*x*scale, 8*y*scale)
            # d = 8 units. The first two cases land on the gap and height
            # boundaries respectively, followed by central and exact cases.
            for radius, absolute in ((6, 2), (12, 5), (8, 8), (8, 2)):
                yield from _sweep("dyadic", c, p, radius*unit, absolute*unit, MIN_POSITIVE)
            if exponent >= 0:
                for radius, relative in ((6, 0.25), (12, 5/12)):
                    yield from _sweep("relative", c, p, radius*unit, MIN_POSITIVE,
                                      relative, relative=True)
            for radius, absolute in ((6, 1.75), (12, 4), (8, 8)):
                yield "gate-only", c, p, radius*unit, absolute*unit, MIN_POSITIVE
            yield ("default", c, p, 8*unit, *DEFAULT_TOLERANCE)


def _oblique_seeds(c, p, scale):
    """Use Decimal only to place binary64 inputs near the two boundaries."""
    d2 = _distance2(c, p)
    with localcontext(Context(prec=100)):
        d = (Decimal(d2.numerator) / Decimal(d2.denominator)).sqrt()
        seeds = []
        for radius in (19*scale, 29*scale):
            r = Decimal.from_float(radius)
            bound = d - r if d > r else (r*r - d*d) / (2*d)
            seeds.append((radius, float(bound), float(bound / max(d, r))))
        return float(d), seeds


def _oblique_cases():
    for exponent in (-1074, -1040, -700, -150, -3, 0, 145, 510, 1000, 1017):
        scale = math.ldexp(1.0, exponent)
        c = (3*scale, -2*scale)
        for point in OBLIQUE_POINTS:
            p = tuple(math.ldexp(float.fromhex(x), exponent) for x in point)
            distance, seeds = _oblique_seeds(c, p, scale)
            for r, a, b in seeds:
                yield from _sweep("oblique", c, p, r, a, MIN_POSITIVE)
                if exponent >= 0:
                    yield from _sweep("oblique-rel", c, p, r, MIN_POSITIVE, b, relative=True)
            for r in _neighbors(distance):
                yield ("default-slopes", c, p, r, *DEFAULT_TOLERANCE)


def _limit_cases():
    large, tiny = MAX_FINITE, MIN_POSITIVE
    # Original binary64 hypot(MAX_FINITE / 2, MAX_FINITE / 2).
    diagonal = float.fromhex("0x1.6a09e667f3bccp+1023")
    for sx, sy in product((-1, 1), repeat=2):
        for c, p, r in (
            ((sx*large/2, sy*0.0), (sx*large, sy*0.0), math.ldexp(1.0, 1023)),
            ((sx*large/2, sy*large/2), (sx*large, sy*large), diagonal),
            ((-sx*large/2, sy*tiny), (sx*large/2, -sy*tiny), large),
            ((-sx*large, sy*tiny), (sx*tiny, -sy*tiny), large),
            ((sx*large, sy*large), (sx*large, sy*large), tiny),
            ((sx*large, sy*large), (-sx*large, -sy*large), large),
            ((sx, sy*0.0), (-sx*0.0, -sy*0.0), 1 + 2**-31),
            ((sx, sy*0.0), (-sx*0.0, -sy*0.0), 1 - 2**-31),
            ((sx*tiny, sy*tiny), (sx*2*tiny, sy*tiny), tiny),
        ):
            for radius in _neighbors(r):
                yield ("limits", c, p, radius, *DEFAULT_TOLERANCE)
                yield "limits-tight", c, p, radius, tiny, tiny
                yield "limits-large", c, p, radius, large, tiny
                yield "limits-rel", c, p, radius, tiny, 0.75


def cases():
    """Keep the first group for each input, distinguishing +0.0 and -0.0."""
    seen = set()
    for group, c, p, r, a, b in chain(_dyadic_cases(), _oblique_cases(), _limit_cases()):
        key = struct.pack(">7d", *c, *p, r, a, b)
        if key not in seen:
            seen.add(key)
            yield _record(group, c, p, r, a, b)


if __name__ == "__main__":
    json.dump(list(cases()), sys.stdout, allow_nan=False, separators=(",", ":"))
