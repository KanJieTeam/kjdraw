"""Independent decimal reference for signed arc segments, with synthetic inputs only."""

import json
import math
import random
from decimal import Decimal, getcontext


def sweep(bulge):
    x = abs(bulge)
    factor = 4
    while x > Decimal("0.1"):
        x /= 1 + (1 + x * x).sqrt()
        factor *= 2
    term = total = x
    i = 1
    while True:
        term *= -x * x
        i += 2
        updated = total + term / i
        if updated == total:
            return factor * total
        total = updated


def segment(a, z, b):
    if not b or a == z:
        return 0.0
    bulge = Decimal(b)
    angle = sweep(bulge)
    # Compute theta - sin(theta) directly, starting with theta^3/3!.
    term = total = angle ** 3 / 6
    i = 3
    while True:
        term *= -angle * angle / ((i + 1) * (i + 2))
        i += 2
        updated = total + term
        if updated == total:
            break
        total = updated
    chord2 = sum((Decimal(x) - Decimal(y)) ** 2 for x, y in zip(a, z))
    radius2 = chord2 * (1 + bulge ** 2) ** 2 / (16 * bulge ** 2)
    return math.copysign(float(radius2 * total / 2), b)


def cases():
    for b in (2.0**-30, 1e-8, 2.0**-52, 0.5, 0.5000000000000001, 1.0,
              1.9999999999999998, 2.0, 3.0, 2.0**-1074, 2.0**-1022,
              2.0**-60, 2.0**600):
        for sign in (1, -1):
            yield [2**28, 2**27], [2**29, 2**27], sign * b
            for e in (537, -537, -600):
                yield [0, 0], [2.0**e, 0], sign * b
    rng = random.Random(6302)
    for _ in range(2050):
        e = rng.choice([-1074, -1022, -600, -54, -51, -30, -26, -20, -10,
                        -4, -1, 0, 1, 2, 3, 27, 490, 600, 1023])
        b = rng.choice([-1, 1]) * math.ldexp(1 + rng.random(), e)
        k = rng.randint(-545, 510) - min(0, e) // 2 - max(0, e)
        coords = [math.ldexp(rng.uniform(-1, 1), max(-1074, min(k, 1023))) for _ in range(4)]
        yield coords[:2], coords[2:], b


if __name__ == "__main__":
    getcontext().prec = 170
    data = []
    for a, z, b in cases():
        result = segment(a, z, b)
        data.append((a, z, b, result if math.isfinite(result) else None))
    print(json.dumps(data, allow_nan=False))
