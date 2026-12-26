"""Generate synthetic straight paths and bound the exact length by integer roots."""
import json
import math
import random
from fractions import Fraction


def lattice(x):
    # The smallest binary64 quantum is 2^-1074.
    a, b = x.as_integer_ratio()
    return a << (1075 - b.bit_length())


def reference(points, closed):
    p = [(lattice(x), lattice(y)) for x, y in points]
    edges = zip(p, p[1:] + (p[:1] if closed else []))
    squares = [(x - u)**2 + (y - v)**2 for (x, y), (u, v) in edges]
    for bits in (0, 64, 256, 1024, 3072, 6144):
        lo = width = 0
        for square in squares:
            radicand = square << (2 * bits)
            root = math.isqrt(radicand)
            lo += root
            width += int(root * root != radicand)
        denominator = 1 << (1074 + bits)
        a = float(Fraction(lo, denominator))
        b = float(Fraction(lo + width, denominator))
        if a == b:
            return a
    raise ArithmeticError('length enclosure did not stabilize')


def fixtures():
    rng = random.Random(8080)
    for i in range(2304):
        closed = bool(rng.randint(0, 1))
        n = rng.randint(2, 17)
        m = i % 6
        if m == 0:
            a = 2.**rng.randint(-1074, -1010)
            points = [(a * rng.randint(-20, 20), a * rng.randint(-20, 20)) for _ in range(n)]
        elif m == 1:
            a = 2.**rng.randint(910, 1010)
            points = [(a * rng.uniform(-5, 5), a * rng.uniform(-8, 8)) for _ in range(n)]
        elif m == 2:
            a = 2.**rng.randint(-900, 989)
            points = [(a * rng.uniform(-1, 1), a * rng.uniform(-1, 1)) for _ in range(n)]
        elif m == 3:
            a = 2.**rng.randint(-920, 967)
            points = [(0, 0), (a, 0)] + [(a, j * a * 2**-53) for j in range(1, n + 1)]
        elif m == 4:
            def scalar():
                return math.ldexp(rng.uniform(-1.9, 1.9), rng.randint(-1074, 1020))
            points = [(scalar(), scalar()) for _ in range(n)]
        else:
            points = [(rng.uniform(-1e7, 1e7), rng.uniform(-1e7, 1e7)) for _ in range(n)]
        yield points, closed
    for i in (-970, -480, -20, 0, 100, 250, 510, 800, 1023):
        a = 2.**i
        half_step = a * 2**-53
        for k in (1, 3, 5, 11):
            yield [(0, 0), (a, 0), (a, k * half_step)], False
            yield [(0, 0), (a, 0), (a, math.nextafter(k * half_step, math.inf))], False
        for delta in (2.**-1074, 2.**-768, 2.**-473, 2.**-112):
            yield [(0, delta), (a, 0), (a, half_step)], False
            yield [(0, 0), (a, 0), (a, half_step), (a, 0), (a, 2**-1074)], False


if __name__ == '__main__':
    print(json.dumps([(p, c, reference(p, c)) for p, c in fixtures()], allow_nan=False))
