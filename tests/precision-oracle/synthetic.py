"""Deterministic binary64 inputs only. No SDK imports or recorded drawings."""

from itertools import product
from math import inf, ldexp, nextafter
from random import Random
from sys import float_info

from filter_cases import filter_cases

ORIENT = "orientation2"
LL = "intersectLineLine2"
LC = "intersectLineCircle2"
CC = "intersectCircleCircle2"
DEFAULT = dict(absolute=1e-9, relative=1e-12, angular=1e-10)
TINY = ldexp(1.0, -1074)
TIGHT = dict(absolute=TINY, relative=TINY, angular=1e-10)
O = (0, 0)


def sample(op, name, *args, tolerance=None, **modes):
    # Round inputs BEFORE making the reference, even for generated integers.
    values = [list(map(float, v)) if isinstance(v, tuple) else float(v) for v in args]
    options = dict(modes)
    if tolerance is not None:
        options["tolerance"] = tolerance
    return dict(id=f"{op}/{name}", op=op, args=values, options=options)


def cases():
    high = 2.0**80
    n = 2**52
    cap = float_info.max
    yield sample(ORIENT, "left", O, (1, 0), (0, 1))
    yield sample(ORIENT, "right", O, (0, 1), (1, 0))
    yield sample(ORIENT, "collinear", (-4, 5), (2, 1), (8, -3))
    yield sample(ORIENT, "repeated", O, O, (1, 2))
    yield sample(ORIENT, "opposite-max", (-cap, 0), (cap, 0), O, tolerance=TIGHT)
    for i, points in enumerate([
        (O, (n, n-1), (n+1, n)),  # determinant +1
        ((1, 1), (high, high), (high, high + 2**28)),
        ((1, 0), (0, 1), (high, -high)),  # low bits lost in subtractions
    ]):
        for j in range(3):
            a, b, c = points[j:] + points[:j]
            yield sample(ORIENT, f"cancel-{i}-{j}", a, b, c, tolerance=TIGHT)
            yield sample(ORIENT, f"reverse-{i}-{j}", a, c, b, tolerance=TIGHT)

    yield sample(LL, "cross", O, (10, 0), (5, -2), (5, 2))
    yield sample(LL, "long", (-high, 0), (high, 0), (1, -1), (1, 2))
    yield sample(LL, "parallel", O, (2, 1), (0, 1), (2, 2))
    yield sample(LL, "overlap", O, (0, 7), (0, 9), (0, 3))
    yield sample(LL, "endpoint", O, (3, 0), (4, 0), (3, 0))
    yield sample(LL, "gap", O, (2, 0), (3, 0), (4, 0))
    yield sample(LL, "coincident", O, (2, 0), (3, 0), (4, 0), modeA="line", modeB="line")
    yield sample(LL, "degenerate", O, (2, 0), (1, 0), (1, 0))
    yield sample(LL, "cancel", O, (n, n-1), (-1, -1), (n, n-1), tolerance=TIGHT)
    yield sample(LL, "overflow", (-cap, 0), (cap, 0), (1, -1), (1, 1), tolerance=TIGHT)
    for i in (0, 1):
        # x and tA are halfway between floats. Alternate the even neighbour.
        x = 1 + i * 2.0**-52
        yield sample(LL, f"tie-{i}", O, (2, 0), (x, -1), (nextafter(x, inf), 1))

    yield sample(LC, "diameter", (-2, 0), (2, 0), O, 1)
    yield sample(LC, "oblique", (-9, -12), (9, 12), (1, 1), 5)
    yield sample(LC, "long", (-high, .5), (high, .5), (-1, 0), 1.5)
    yield sample(LC, "reversed", (high, .5), (-high, .5), (-1, 0), 1.5)
    yield sample(LC, "subnormal", (-high, 0), (high, 0), O, TINY)
    yield sample(LC, "collapsed", O, (2, 0), (1, 0), 1 / high)
    yield sample(LC, "point-circle", O, (3, 0), (1, 0), 0)
    yield sample(LC, "degenerate", O, O, (1, 0), 1)
    yield sample(LC, "invalid-radius", O, (2, 0), O, -1)
    yield sample(LC, "overflow-direction", (-cap, 0), (cap, 0), O, 1)
    yield sample(LC, "overflow-root", O, (1, 0), (cap, 0), cap, mode="line")
    for e in (-26, -500, -536, -537, -800):
        y = 2.0**e
        yield sample(LC, f"cancel-{e}", (-high, y), (high, y), (-1, 0), 1)
    for mode in ("line", "ray", "segment"):
        yield sample(LC, mode, O, (1, 0), (1, 0), 2, mode=mode)
        yield sample(LL, mode, O, (1, 0), (2, 2), (2, 1), modeA=mode, modeB="line")
        yield sample(LL, f"b-{mode}", O, (1, 0), (.5, 1), (.5, 2), modeB=mode)

    yield sample(CC, "triangle", O, 5, (6, 0), 5)
    yield sample(CC, "coincident", (1, 2), 3, (1, 2), 3)
    yield sample(CC, "concentric", O, 2, O, 1)
    yield sample(CC, "point-circle", (3, 4), 0, O, 5)
    yield sample(CC, "invalid-radius", O, -1, (1, 0), 2)
    yield sample(CC, "contained", O, 7, (3, 4), 1)
    yield sample(CC, "collapsed", (0, high), 1, (1, high), 1)
    yield sample(CC, "opposite-max", (-cap, 0), cap, (cap, 0), cap)
    for i, (a, r, b, s) in enumerate([
        (O, high, (high, 0), 1),
        ((-1, 0), 1, O, 2.0**-500),
        ((3, 5), 13, (-7, -2), 5),
        (O, 2, (1, 1), 2),
        (O, 1, (2*TINY, 0), 1),
    ]):
        yield sample(CC, f"pair-{i}", a, r, b, s, tolerance=TIGHT)
        yield sample(CC, f"swap-{i}", b, s, a, r, tolerance=TIGHT)

    for tag, tol in (("default", None), ("tight", TIGHT)):
        yield sample(ORIENT, tag, O, (1, 0), (1, 2.0**-50), tolerance=tol)
        yield sample(LL, tag, O, (1, 0), (0, 2.0**-40), (1, 2.0**-40), tolerance=tol)
        yield sample(LC, tag, O, (1, 0), (1, 0), 1/high, tolerance=tol)
        yield sample(CC, tag, O, 1, (2.0**-40, 0), 1, tolerance=tol)
        for i, direction in enumerate((-inf, 1, inf)):
            y = nextafter(1.0, direction)
            yield sample(LC, f"tangent-{tag}-{i}", (-1, y), (1, y), O, 1, tolerance=tol)
            yield sample(CC, f"external-{tag}-{i}", O, 1, (2*y, 0), 1, tolerance=tol)
            yield sample(CC, f"internal-{tag}-{i}", O, 2, (y, 0), 1, tolerance=tol)
    # Absolute and relative parameter margins, including their closed boundaries.
    for tag, tol, limit in [
        ("absolute", dict(DEFAULT, absolute=.25), 1.25),
        ("relative", dict(DEFAULT, relative=.5), 2.0),
    ]:
        lower = -max(tol["absolute"], tol["relative"])
        for i, x in enumerate([limit, nextafter(limit, inf), lower, nextafter(lower, -inf)]):
            yield sample(LL, f"{tag}-{i}", O, (1, 0), (x, -1), (x, 1), tolerance=tol)
            yield sample(LC, f"{tag}-{i}", O, (1, 0), (x, 0), 0, tolerance=tol)

    for mode_a in ("segment", "ray", "line"):
        for mode_b in ("segment", "ray", "line"):
            for start in (-2, 0, .5, 1, 2):
                for step in (-1, 1):
                    tag = f"collinear-{mode_a}-{mode_b}-{start}-{step}"
                    yield sample(LL, tag, O, (1, 0), (start, 0), (start+step, 0),
                                 modeA=mode_a, modeB=mode_b)
    for op, args in [
        (ORIENT, (O, (1, 0), (1, 1e-10))),
        (LL, (O, (1, 0), (1+1e-10, -1), (1+1e-10, 1))),
        (LC, (O, (1, 0), (2+1e-10, 0), 1)),
        (CC, (O, 1, (1e-10, 0), 1)),
    ]:
        for key, value in (("absolute", 1e-12), ("relative", 1e-7), ("angular", 1e-15)):
            yield sample(op, f"partial-{key}", *args, tolerance={key: value})
            # Keep the original three invalid orientation inputs as regression cases.
            invalid = (O, (1, 0), (0, 1)) if op == ORIENT else args
            yield sample(op, f"invalid-{key}", *invalid, tolerance={**DEFAULT, key: 0.0})
    yield sample(LC, "signed-zero", (-1, -0.0), (1, -0.0), O, 1)
    length = 2**40
    yield sample(LL, "signed-zero-endpoint", (-0.0, 0), (length, 0), (0, -0.0), (length, 1))
    yield sample(CC, "signed-zero-point", (-0.0, 0), 0, O, 2.0**-40)
    for tag, a, b, c, d in [
        ("remote-contact", O, (length, 0), (0, 1), (length, 0)),
        ("near-overflow", (0, cap/2), (cap/2, cap),
         (2.0**1023, cap - 2.0**971), (2.0**1023 + 2.0**971, cap)),
    ]:
        for swap, (p, q, r, s) in enumerate([(a, b, c, d), (c, d, a, b)]):
            for i, first in enumerate([(p, q), (q, p)]):
                for j, second in enumerate([(r, s), (s, r)]):
                    yield sample(LL, f"{tag}-{swap}-{i}-{j}", *first, *second)
    for i, line in enumerate([((-length, 0), (1-length, 0)), ((1-length, 0), (-length, 0))]):
        yield sample(LL, f"remote-span-{i}", *line, O, (1, 0), modeA="line")
    yield from shallow_crossings(length)
    yield from extended_crossings()
    yield from projection_offsets(length)
    yield from ray_limits()
    yield from diagonal_gaps()
    yield sample(CC, "identical-points", (3, 4), 0, (3, 4), 0)
    yield sample(CC, "nearby-points", O, 0, (2.0**-40, 0), 0)

    for e in (-1074, -1022, -600, -537, -536, -500, -250, -80, -15, 0,
              30, 80, 250, 256, 500, 511, 512, 600, 900, 1020):
        s = ldexp(1.0, e)
        tag = f"scale-{e}"
        yield sample(ORIENT, tag, O, (s, 2*s), (-2*s, s), tolerance=TIGHT)
        yield sample(LL, tag, (-2*s, -s), (3*s, 2*s), (s, -2*s), (s, 2*s), tolerance=TIGHT)
        yield sample(LC, tag, (-3*s, s), (3*s, s), O, 2*s, tolerance=TIGHT)
        yield sample(CC, tag, O, 3*s, (2*s, s), 2*s, tolerance=TIGHT)

    rng = Random(0x4B4A)
    for i in range(48):
        # A small lattice with an exactly representable common translation.
        s = ldexp(1.0, (-200, -5, 0, 60, 300, 900)[i % 6])
        origin = (2**40 if i % 4 < 2 else 0) * s
        a, b, c, d = [(origin + (rng.getrandbits(6)-32)*s,
                       -origin + (rng.getrandbits(6)-32)*s) for _ in range(4)]
        tag = f"lattice-{i}"
        yield sample(ORIENT, tag, a, b, c, tolerance=TIGHT)
        yield sample(LL, tag, a, b, c, d, modeA="line", modeB="line", tolerance=TIGHT)
        yield sample(LC, tag, a, b, c, 24*s, mode="line", tolerance=TIGHT)
        yield sample(CC, tag, a, 29*s, b, 23*s, tolerance=TIGHT)

    yield from large_winding()
    yield from mixed_scales()
    yield from wide_intersections()
    yield from filter_cases()
    yield from segment_gaps()
    # B projects to a single point on A's dominant axis in both orders.
    horizontal, vertical = ((-2, 0), O), ((1, 0), (1, 2))
    for swap, (a, b) in enumerate(((horizontal, vertical), (vertical, horizontal))):
        yield sample(LL, f"constant-gap-{swap}", *a, *b,
                     tolerance=dict(absolute=2.0**-20, relative=1.0))
    yield from single_zero_limits()


def large_winding():
    """Run the original 13 cases without requiring the external lab checkout."""
    n = 2**28
    length = 2*n
    tight = dict(absolute=1e-30, relative=1e-30, angular=1e-30)
    for r, y in [(1, 0), (1, 1), (1, 2), (17, 0)]:
        for tag, tolerance in [("default", None), ("tight", tight)]:
            yield sample(LC, f"large46-{r}-{y}-{tag}", (-length, y), (length, y),
                         O, r, tolerance=tolerance)
    yield sample(ORIENT, "large46", O, (n, n-1), (n+1, n), tolerance=tight)
    yield sample(LL, "large46", (-n, 1-n), (n, n-1), (-1-n, -n), (n+1, n),
                 tolerance=tight)
    for r, y in [(n, 1), (n, 0), (n+.5, 32768)]:
        yield sample(CC, f"large46-{y}", O, r, (length, y), r, tolerance=tight)


def shallow_crossings(h):
    """Exact crossings within both defining spans, at a shallow angle."""
    horizontal = (O, (h, 0))
    for family, other in [
        ("shared", ((0, 1), (h, 0))),
        ("junction", ((0, .25), (h/2, 0))),
        ("proper", ((0, .25), (h/2, -.25))),
        # Only one of the directed projection tests detects the offset.
        ("asymmetric", ((h/4, 3/16), (3*h/2, -7/16))),
    ]:
        for swap, (a, b) in enumerate([(horizontal, other), (other, horizontal)]):
            for i, first in enumerate((a, a[::-1])):
                for j, second in enumerate((b, b[::-1])):
                    for m in ("segment", "line", "ray"):
                        for n in ("segment", "line", "ray"):
                            if family == "shared" and m == n == "segment":
                                continue  # already present as remote-contact
                            name = f"shallow-{family}-{swap}-{i}-{j}-{m}-{n}"
                            yield sample(LL, name, *first, *second, modeA=m, modeB=n)


def extended_crossings():
    """An intersection on a known span but beyond a line/ray direction point."""
    for scale, (h, step) in enumerate([(2.0**40, 1), (2.0**1023, 1), (2.0**1023, .25)]):
        for family, span in [("end", ((0, 1), (h, 0))), ("mid", ((0, .25), (h, -.25)))]:
            for sign in (-1, 1):
                axis = (O, (sign*step, 0))
                for flip, edge in enumerate((span, span[::-1])):
                    for m in ("line", "ray"):
                        for n in ("line", "ray", "segment"):
                            name = f"extended-{scale}-{family}-{sign}-{flip}-{m}-{n}"
                            yield sample(LL, name+"-0", *axis, *edge, modeA=m, modeB=n)
                            yield sample(LL, name+"-1", *edge, *axis, modeA=n, modeB=m)


def projection_offsets(h):
    """Unequal parallel supports and a shallow crossing beyond the shorter span."""
    e = 2.0**-20
    limit = e/4
    unbounded = tuple(product(("line", "ray"), repeat=2))
    modes = (("segment", "segment"), ("segment", "ray"), ("ray", "segment"),
             ("segment", "line"), ("line", "segment"), *unbounded)
    for swap in (0, 1):
        for i in (0, 1):
            for j in (0, 1):
                suffix = f"{swap}-{i}-{j}"
                a, b = (O, (h, 0)), ((0, .25), (h/2, 1/16))
                first, second = (b, a) if swap else (a, b)
                args = first[::1-2*i] + second[::1-2*j]
                m, n = ("segment", "line") if swap else ("line", "segment")
                yield sample(LL, "shallow-miss-"+suffix, *args, modeA=m, modeB=n)
                # The supports meet at (t, s) = (2/3, 4/3) before reversals.
                # Only a reversed ray on the shorter span excludes that point.
                for m, n in unbounded:
                    yield sample(LL, f"shallow-miss-{suffix}-{m}-{n}", *args, modeA=m, modeB=n)
                for k, y in enumerate((nextafter(limit, 0), limit, nextafter(limit, inf))):
                    a, b = (O, (1, 0)), ((0, y), (4, y))
                    first, second = (b, a) if swap else (a, b)
                    for m, n in modes:
                        yield sample(LL, f"offset-{k}-{suffix}-{m}-{n}",
                                     *first[::1-2*i], *second[::1-2*j], modeA=m, modeB=n,
                                     tolerance=dict(absolute=e, relative=2.0**-50))


def ray_limits():
    """Finite intersections of opposite rays, either side of the origin."""
    e = 2.0**-20
    for tag, tol in [("abs", dict(absolute=e, relative=2.0**-50)),
                     ("rel", dict(absolute=2.0**-50, relative=e))]:
        for k, size in enumerate((nextafter(e, 0), e, nextafter(e, inf), 2*e)):
            for sign in (-1, 1):
                x = sign * size
                # The common projection is x, y and y respectively. In the
                # last pair one direction is diagonal, the other steeper.
                for axis, tip, p, q in [
                    ("x", (1, 0), (x, e/8), (x-4, 3*e/8)),
                    ("y", (0, 1), (e/8, x), (3*e/8, x-4)),
                    ("diag", (1, 1), (x-e/8, x), (x-e/8-4, x-4-e/16)),
                ]:
                    for swap, args in enumerate([(O, tip, p, q), (p, q, O, tip)]):
                        yield sample(LL, f"ray-limit-{tag}-{axis}-{sign}-{k}-{swap}", *args,
                                     modeA="ray", modeB="ray", tolerance=tol)


def diagonal_gaps():
    """Near 45 degrees, A prefers x and B prefers y."""
    e = 2.0**-20
    t = e / 16
    tol = dict(absolute=e, relative=2.0**-50)
    for m, n in (("segment", "segment"), ("segment", "ray"), ("ray", "segment")):
        for k, (x, y) in enumerate(((e/4, e/4), (3*e/4, e/4), (e/4, 3*e/4), (3*e/4, -e/4))):
            a = (O, (-0.5, t-0.5))
            b = ((x, y), (x+0.5-t, y+0.5))
            tag = f"diagonal-gap-{m}-{n}-{k}"
            yield sample(LL, tag+"-0", *a, *b, modeA=m, modeB=n, tolerance=tol)
            yield sample(LL, tag+"-1", *b, *a, modeA=n, modeB=m, tolerance=tol)


def segment_gaps():
    """A unit span to the left of zero and a four-unit span to the right."""
    def sides(x, step):
        edge = ((x, 0), (x+step, 0))
        # Reverse segments independently. Rays always point away from the gap.
        return (("segment", 0, edge), ("segment", 1, edge[::-1]), ("ray", 0, edge))

    e = 2.0**-20
    for tag, tol in [("abs", dict(absolute=e, relative=2.0**-50)),
                     ("rel", dict(absolute=2.0**-50, relative=e))]:
        # All lengths are exact. At e+e² only the relative limit at the
        # short segment's t=1 end admits the gap: e+e² < e/(1-e).
        for k, gap in enumerate((-2*e, 0, e-e*e, e, e+e*e, 2*e)):
            for (m, i, short), (n, j, long) in product(sides(0, -1), sides(gap, 4)):
                if m == n == "ray":
                    continue
                name = f"segment-gap-{tag}-{k}-{m}-{n}-{i}-{j}"
                yield sample(LL, name+"-0", *short, *long, modeA=m, modeB=n, tolerance=tol)
                yield sample(LL, name+"-1", *long, *short, modeA=n, modeB=m, tolerance=tol)


def single_zero_limits():
    """One point circle, with separate distance and imaginary chord limits."""
    def both(name, center, radius, point, tol=None):
        yield sample(CC, f"single-zero-{name}-0", center, radius, point, 0, tolerance=tol)
        yield sample(CC, f"single-zero-{name}-1", point, 0, center, radius, tolerance=tol)

    cap, span = float_info.max, 2.0**1023
    yield from both("default-origin", (1, 0), 1+2.0**-31, O)
    yield from both("default-max", (cap/2, 0), span, (cap, 0))

    h = 2.0**20
    for tag, center, point, d, gap in [
        ("origin", (3, 4), O, 5, 5/h),
        ("far", (h+3, 4-h), (h, -h), 5, 5/h),
        ("max", (cap-span, 0), (cap, 0), span, span/h),
        ("subnormal", (0, -5*TINY), (0, 3*TINY), 8*TINY, 4*TINY),
    ]:
        # Outside the circle the distance gap dominates. Inside, the
        # imaginary half-chord is gap + gap²/(2d). Form the exact dyadic
        # ratio first so neither extreme scale needs a floating-point square.
        for side, radius, limit in [
            ("out", d-gap, gap),
            ("in", d+gap, gap + gap*(gap/d)/2),
        ]:
            for k, absolute in enumerate((nextafter(limit, 0), limit, nextafter(limit, inf))):
                yield from both(f"{tag}-{side}-{k}", center, radius, point,
                                dict(absolute=absolute, relative=TINY))


def mixed_scales():
    """Independent exponents on every component, including subnormals."""
    rng = Random(127412)
    exponents = (-1074, -1020, -600, -520, -150, -20, 0, 3, 8, 52, 160, 480, 900, 1016)
    modes = ("line", "segment", "ray")
    tolerances = (DEFAULT, TIGHT, dict(absolute=2.0**-40, relative=.5, angular=1e-8),
                  dict(absolute=1.0, relative=1.0, angular=1e-6))

    def component():
        return ldexp(rng.randint(-127, 127), rng.choice(exponents))

    for i in range(320):
        a, b, c, d = [(component(), component()) for _ in range(4)]
        ra, rb = abs(component()), abs(component())
        tol = rng.choice(tolerances)
        tag = f"mixed-{i}"
        yield sample(LL, tag, a, b, c, d, modeA=rng.choice(modes),
                     modeB=rng.choice(modes), tolerance=tol)
        yield sample(LC, tag, a, b, c, ra, mode=rng.choice(modes), tolerance=tol)
        yield sample(CC, tag, a, ra, b, rb, tolerance=tol)
        yield sample(ORIENT, tag, a, b, c, tolerance=tol)


def wide_intersections():
    """Construct finite crossings with widely separated binary64 exponents."""
    span = ldexp(1.0, 1023)
    cap = float_info.max
    # A one-subnormal translation moves the exact magnitude across a
    # tolerance edge even when all floating point differences look identical.
    # Absolute: |det| = (span + side*TINY) * k*TINY.
    # Relative: compare |(span-side*TINY, y)| with span, since rel=y/span.
    # In all cases y² < 2*span*TINY - TINY².
    for i, k in enumerate((1, 2, 3, 5, 8, 13, 34, 144, 610, 2048, 8192, 65536)):
        y = k * (span * TINY)
        for j, side in enumerate((-1, 0, 1)):
            b, c = (span, 0), (0, k*TINY)
            yield sample(ORIENT, f"wide-absolute-{i}-{j}", (-side*TINY, 0), b, c,
                         tolerance=dict(TIGHT, absolute=y))
            yield sample(ORIENT, f"wide-relative-{i}-{j}", (side*TINY, 0), b, (span, -y),
                         tolerance=dict(TIGHT, relative=k*TINY))
    # In units of TINY, 2**52 is the first normal. Include both tie parities.
    for i, k in enumerate((0, 1, 2, 3, 2**20-1, 2**20, 2**51-1, 2**51,
                           2**52-4, 2**52-3, 2**52-2, 2**52-1)):
        lo, hi = -TINY, (2*k+2)*TINY
        x = ldexp(2*k+1, -52)  # x / span = (k + 1/2) * TINY, exactly
        end = -span if i % 4 < 2 else span
        for j, side in enumerate((-1, 0, 1)):
            # Intersect y = side*x with the almost vertical segment. The
            # midpoint (lo+hi)/2 is divided by 1 - side*(hi-lo)/(2*cap).
            yield sample(LL, f"wide-midpoint-{i}-{j}", (-cap, -side*cap), (cap, side*cap),
                         (lo, -cap), (hi, cap), tolerance=TIGHT)
            # Moving the origin by one subnormal straddles a tie in |tA|.
            # The reversed line also tests rounding to negative zero.
            yield sample(LL, f"wide-parameter-{i}-{j}", (-side*TINY, 0), (end, end),
                         (x, -TINY), (x, 3), modeA="line", tolerance=TIGHT)

    for i, e in enumerate((-1022, -1000, -800, -538, -512, -100, 0, 100, 510, 512, 900, 1022)):
        r = ldexp(1.0, e)
        d = ldexp(1.0, e//2 - 537)  # d**2 = r*TINY in exact arithmetic
        for j, side in enumerate((-1, 1)):
            # The smaller |x| is r - sqrt(r**2 - (d +/- TINY)**2).
            # It rounds to TINY or zero even when the other root is huge.
            yield sample(LC, f"wide-cancel-{i}-{j}", (-cap, d), (cap, d),
                         (r if i % 2 else -r, side*TINY), r, tolerance=TIGHT)
            # Moving the center inward by TINY or 3*TINY splits the tangent.
            yield sample(LC, f"wide-tangent-{i}-{j}", (r, -cap), (r, cap/2),
                         ((2*j+1)*TINY, TINY), r, tolerance=TIGHT)
            # One step towards the secant side of internal / external contact.
            yield sample(CC, f"wide-tangent-{i}-{j}", (0, -span), span,
                         (TINY, side*nextafter(r, 0)), r, tolerance=TIGHT)

    for i, m in enumerate(range(46, 58)):
        # R has exponent 1023 and q**2 = R*TINY. Subtracting the two
        # circle equations gives x = -TINY/2 for the first center. Moving
        # the offset to y puts the two roots on opposite sides of that tie.
        radius = ldexp(m*m, 1012)
        q = ldexp(m, -31)
        for j, center in enumerate(((-TINY, 0), (0, TINY))):
            yield sample(CC, f"wide-cancel-{i}-{j}", (-radius, 0), radius,
                         center, q, tolerance=TIGHT)
