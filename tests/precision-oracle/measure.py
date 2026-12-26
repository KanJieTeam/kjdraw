"""Deterministic measurement fixtures. No imports from KJDraw."""
import json
import math
import random
from decimal import Decimal as D, localcontext
from fractions import Fraction as F


def sweep(bulge):
    """Evaluate 4 atan(|b|) by halving and a direct alternating sum."""
    x = abs(D(bulge))
    factor = 4
    while x > D('0.1'):
        x /= 1 + (1 + x * x).sqrt()
        factor *= 2
    term = total = x
    i = 1
    while True:
        term *= -x * x
        i += 2
        value = total + term / i
        if value == total:
            return factor * total
        total = value


def binary(value):
    # Only nonnegative lengths and radii can overflow on these inputs.
    try:
        f = float(value)
    except OverflowError:
        return 'Infinity'
    return f if math.isfinite(f) else 'Infinity'


def chord(a, b):
    x, y = D(a[0]) - D(b[0]), D(a[1]) - D(b[1])
    return (x * x + y * y).sqrt()


def segment(a, b, g):
    c = chord(a, b)
    if not c:
        return
    angle = sweep(g) * (-1 if g < 0 else 1)
    r = c * (1 + D(g)**2) / (4 * abs(D(g)))
    # Leave overflowing segment areas to the separate area audit.
    if r * r * abs(angle) <= D('1e307'):
        yield 'bulge', [a, b, g], list(map(binary, [c, r, angle, r * abs(angle)]))


def fixtures():
    rng = random.Random(6411)
    uniform = rng.uniform

    def datum():
        return math.ldexp(uniform(-1.9999, 1.9999), rng.randint(-1074, 1023))

    for b in [2.**-1074, 2.**-1022, 2.**-535, .125, .5, 1., 1.25, 4., 2.**61, 2.**600, 2.**1023]:
        for sign in (1, -1):
            for span in (2.**-1074, 2.**-1060, 2.**-520, 1., 2.**479):
                yield from segment([0., 0.], [span, span], sign * b)
    for _ in range(3300):
        e = rng.choice([-1074, -1070, -1022, -530, -50, -22, -2, -1, 0, 1, 2, 3, 4, 500, 970, 1023])
        b = math.ldexp(1 + rng.random(), e) * rng.choice([1, -1])
        scale = rng.randint(-1074, 500 - max(e, 0))
        p = [math.ldexp(uniform(-1.999, 1.999), scale) for _ in range(4)]
        yield from segment(p[:2], p[2:], b)

    turn = F(2 * math.pi)
    for i in range(2100):
        a, z = (datum(), datum()) if i % 2 else (uniform(-10, 10), uniform(-10, 10))
        cw, r = bool(rng.getrandbits(1)), abs(datum())
        angle = (F(z) - F(a)) % turn
        if cw and angle:
            angle -= turn
        yield 'arc', [a, z, cw, r], [float(angle), binary(abs(angle) * F(r))]

    pi = sweep(1)
    for _ in range(1100):
        r = abs(datum())
        yield 'circle', [r], [binary(2 * pi * D(r)), binary(pi * D(r)**2)]
    for i in range(1000):
        a, b = [datum(), datum()], [datum(), datum()]
        if i % 3 == 0:
            a[0], b[0] = uniform(1., 1.999) * 2**1023, uniform(1., 1.999) * 2**1023
        yield 'midpoint', [a, b], [float((F(x) + F(y)) / 2) for x, y in zip(a, b)]

    rng.seed(6422)
    for i in range(1400):
        s = 2.**rng.choice([-1074, -1064, -540, -30, 0, 60, 498])
        n = rng.randint(3, 15)
        origin = rng.choice([0., 0., 2.**36])
        points = [[s * (origin + uniform(-4., 4.)), s * uniform(-6., 6.)] for _ in range(n)]
        bulges = [rng.choice([0., 0., .5, 1., math.ldexp(uniform(-1., 1.), rng.randint(-1020, 480)),
                              uniform(-3., 3.)]) for _ in points]
        bulges[0] = rng.choice([1., -.125, .0625])
        closed = i % 2 == 0
        total = D(0)
        for a, z, g in zip(points, points[1:] + (points[:1] if closed else []), bulges):
            c = chord(a, z)
            total += c if not g else c * sweep(g) * (1 + D(g)**2) / (4 * abs(D(g)))
        yield 'path', [points, bulges, closed], [binary(total)]


def generate(precision):
    with localcontext() as ctx:
        ctx.prec = precision
        return json.dumps(list(fixtures()), allow_nan=False, separators=(',', ':'))


if __name__ == '__main__':
    rows = generate(170)
    if rows != generate(230):
        raise ArithmeticError('reference rounding did not stabilize')
    print(rows)
