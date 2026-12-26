"""Synthetic checks for one-sided intersection filters. IDs are global across operations."""

from itertools import count
from math import inf, nextafter


def _neighbors(x):
    return nextafter(x, -inf), x, nextafter(x, inf)


def filter_cases():
    from synthetic import sample, LL, LC, CC

    ids = count()

    def case(op, *args, **options):
        return sample(op, f"filter-{next(ids)}", *args, **options)

    origin = (0, 0)

    # ordinary: LL 0-47, LC 48-95, CC 96-143. All are strict misses.
    scales = (2.0**-10, 0.025, 0.5, 1, 10, 128, 2**16, 2**30)
    for s in scales:
        a, b = (-2*s, -s), (2*s, s)
        c, d = (6*s, -2*s), (6*s, 6*s)
        e, f = (-3*s, -6*s), (-9*s, 0)
        # On a -> b the two supports meet at t = 2 and t = -1.
        yield case(LL, a, b, c, d)
        yield case(LL, d, c, a, b, modeA="line")
        yield case(LL, a, b, e, f, modeA="ray", modeB="line")
        yield case(LL, f, e, a, b, modeA="line", modeB="ray")
        yield case(LL, b, a, d, c, modeA="ray", modeB="ray")
        yield case(LL, e, f, b, a)
    for s in scales:
        a, b = (-3*s, -4*s), (3*s, 4*s)
        yield case(LC, a, b, (-4*s, 3*s), 2*s)
        yield case(LC, b, a, (6*s, -8*s), 5*s, mode="ray")
        yield case(LC, a, b, (4*s, 8*s), s, mode="line")
        yield case(LC, origin, (0, -2*s), (5*s, -s), 3*s)
        yield case(LC, (s, s), (-s, s), (-2*s, -4*s), s, mode="ray")
        yield case(LC, (-s, 2*s), (2*s, -s), (4*s, 5*s), 4*s, mode="line")
    for s in scales:
        a, b = (-s, 2*s), (2*s, -2*s)
        yield case(CC, a, s, b, 2*s)
        yield case(CC, b, 3*s, a, s/2)
        yield case(CC, a, 8*s, b, s)
        yield case(CC, a, 2*s, b, 9*s)
        yield case(CC, origin, 2*s, (0, -8*s), 3*s)
        yield case(CC, (s, s), 6*s, (-s, s), s)

    # degenerate: LL 144-159, LC 160-175, CC 176-191.
    # Length squared equal to the margin still requires a direction error,
    # even when the supports would otherwise be easy to exclude.
    lengths = (2.0**-16, 2.0**-8, 0.125, 0.5)
    for i, s in enumerate(lengths):
        tol = dict(absolute=s*s, relative=2.0**-80)
        for x in (0, *_neighbors(s)):
            short, far = (origin, (x, 0)), ((8*s, -s), (8*s, s))
            args = short + far if i % 2 else far + short
            yield case(LL, *args, tolerance=tol)
    for s in lengths:
        for x in (0, *_neighbors(s)):
            yield case(LC, origin, (x, 0), (6*s, 5*s), s,
                       tolerance=dict(absolute=s*s, relative=2.0**-80))
    for i, s in enumerate(lengths):
        # Within the center tolerance, even disjoint tiny circles coincide.
        tol = dict(absolute=s, relative=2.0**-80)
        r = s/8 if i % 2 else 0
        yield case(CC, origin, s, origin, s, tolerance=tol)
        for x in _neighbors(s):
            yield case(CC, origin, r, (x, 0), r, tolerance=tol)

    # crossing: LL 192-203, LC 204-215, CC 216-227.
    scales = (2.0**-12, 1, 2**14, 2**48)
    for s in scales:
        yield case(LL, (-3*s, s), (s, -s), (-s, -s), (-s, s))
        yield case(LL, origin, (s, s), (3*s, s), (3*s, 0), modeA="ray", modeB="line")
        # The supports meet behind A, but the near-parallel spans overlap
        # under the projection convention.
        y = s * 2.0**-30
        yield case(LL, origin, (4*s, 0), (s, y), (5*s, 2*y),
                   tolerance=dict(absolute=2.0**-40, relative=2.0**-24))
    for s in scales:
        yield case(LC, (-3*s, -4*s), (3*s, 4*s), (s, 0), 2*s)
        yield case(LC, origin, (0, -s), origin, 3*s, mode="ray")
        yield case(LC, origin, (s, 0), (-5*s, s), 2*s, mode="line")
    for s in scales:
        yield case(CC, (-s, s), 3*s, (2*s, -3*s), 4*s)
        yield case(CC, origin, 8*s, (-6*s, 0), 3*s)
        yield case(CC, (s, -s), 2*s, (0, 2*s), 2*s)

    # cancel: LL 228-245, LC 246-263, CC 264-281. Each triple moves
    # just one input coordinate. Keep the exact residual above tolerance.
    scales = (2.0**-24, 1, 2**36)
    n, m = 2**52, 2**53
    tight = dict(absolute=2.0**-180, relative=2.0**-180)
    for s in scales:
        # n*n - (n-1)*(n+1) = 1, but both products round to n*n.
        for y in _neighbors((n-1)*s):
            yield case(LL, origin, (n*s, (n-1)*s), (-s, -s), (n*s, y), tolerance=tight)
        # At x = s, m*s + x is a tie. One step up changes the rounded
        # difference by 2*s although the exact intersection barely moves.
        for x in _neighbors(s):
            yield case(LL, origin, (s, 0), (-m*s, -m*s), (x, s), tolerance=tight)
    for s in scales:
        for y in _neighbors(-s):
            yield case(LC, (-(n+1)*s, -n*s), (-s, y), origin, s/n,
                       mode="line", tolerance=tight)
        for x in _neighbors(s):
            yield case(LC, (-m*s, -m*s), (x, s), origin, s/4, tolerance=tight)
    for s in scales:
        # Outer contact loses the small addend in the center distance.
        # Inner contact subtracts two nearly equal squared radii.
        for x in _neighbors(s):
            yield case(CC, (-m*s, 0), m*s, (x, 0), s, tolerance=tight)
        for x in _neighbors(s):
            yield case(CC, origin, (n-1)*s, (x, 0), n*s, tolerance=tight)

    # tangent: LC 282-293, CC 294-317. Oblique 3-4-5 contacts.
    scales = (2.0**-12, 1, 2**12, 2**50)
    for s in scales:
        for x in _neighbors(-s):
            yield case(LC, origin, (6*s, 8*s), (x, 7*s), 5*s)
    for s in scales:
        # Exercise both accepted and rejected gaps on the disjoint side.
        tol = dict(relative=2.0**-24) if s == 2**12 else None
        for radius in (3*s, 7*s):
            for x in _neighbors(3*s):
                yield case(CC, origin, radius, (x, 4*s), 2*s, tolerance=tol)

    # domain: LL 318-347, LC 348-377. The upper edge is the larger of
    # 1 + absolute and 1 / (1 - relative). Some edges round in binary64.
    limits = (
        (2.0**-5, None, -1e-9, 1 + 1e-9),
        (1, dict(absolute=2.0**-20), -2.0**-20, 1 + 2.0**-20),
        (2**10, dict(relative=0.125), -0.125, 8/7),
        (2**26, dict(relative=0.5), -0.5, 2),
        (2**48, dict(relative=0.75), -0.75, 4),
    )
    for s, tol, lo, hi in limits:
        # Fix the far endpoint. The crossing moves by half the input step,
        # so clipping a rounded parameter can admit an out-of-domain point.
        for x in _neighbors(s*lo):
            yield case(LL, origin, (s, 0), (x, -s), (s*lo, s),
                       modeA="ray", modeB="line", tolerance=tol)
        for x in _neighbors(s*hi):
            yield case(LL, (x, -s), (s*hi, s), origin, (s, 0), tolerance=tol)
    for s, tol, lo, hi in limits:
        # Only the nearer root can enter the domain. Perturb the center
        # after adding the radius so all three input values are distinct.
        for x in _neighbors(2*s*lo):
            yield case(LC, origin, (s, 0), (x, 0), -s*lo, mode="ray", tolerance=tol)
        for x in _neighbors(s*hi + s/4):
            yield case(LC, origin, (s, 0), (x, 0), s/4, tolerance=tol)

    # range: LL 378-383, LC 384-389, CC 390-395. Straddle both inclusive
    # magnitude cutoffs with a single ULP change in the x coordinate.
    tiny = dict(absolute=2.0**-500, relative=2.0**-500)
    for op in (LL, LC, CC):
        for edge in (1e-70, 1e70):
            for x in _neighbors(edge):
                if op == LL:
                    yield case(LL, origin, (edge, 0), (x, 0), (0, edge), tolerance=tiny)
                elif op == LC:
                    yield case(LC, origin, (0, edge), (x, 0), edge, mode="line", tolerance=tiny)
                else:
                    yield case(CC, origin, edge, (x, 0), 0, tolerance=tiny)
