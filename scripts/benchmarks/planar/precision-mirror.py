"""Independent binary64 mirror fixtures. Emit JSON on stdout."""

from fractions import Fraction as Q
import json
import math
import random
import sys


def projection(start, end):
    p = tuple(map(Q, start))
    direction = [Q(b) - a for a, b in zip(p, end)]
    denominator = sum(d*d for d in direction)
    if denominator <= Q(1e-9)**2:
        return None

    def reflect(point):
        t = sum((Q(x)-a)*d for x, a, d in zip(point, p, direction)) / denominator
        return [2*(a+t*d)-Q(x) for a, d, x in zip(p, direction, point)]
    return reflect


def matrix(start, end):
    reflect = projection(start, end)
    if reflect is None:
        return "short"
    origin = reflect([0, 0])
    columns = [x-y for point in ([1, 0], [0, 1]) for x, y in zip(reflect(point), origin)]
    try:
        return list(map(float, columns + origin))
    except OverflowError:
        return "overflow"


def axes():
    rng = random.Random(734721)
    largest = sys.float_info.max
    tiny = math.ulp(0.0)

    def number():
        if rng.randrange(4) == 0:
            return rng.choice([-largest, -1, -tiny, 0, tiny, 1, largest])
        return math.ldexp(rng.uniform(-1, 1), rng.randint(-1073, 1023))

    for _ in range(1500):
        yield [number(), number()], [number(), number()]
    for _ in range(200):
        a, b = number(), number()
        yield [a, b], [b, a]
    for vertical in (True, False):
        for _ in range(150):
            a, b, c = number(), number(), number()
            yield [a, b], [a, c] if vertical else [c, b]
    for k in range(1, 12, 2):
        yield [k*2**-53, -1], [.5+k*2**-53, -.5]
    yield [0, tiny], [largest, largest]
    yield [tiny, 0], [largest, largest]
    yield [-0., -0.], [0., 1]
    yield [-0., -0.], [1., 0.]


def relation(circle, other):
    """Classify the exact input values, including rounded output coordinates."""
    cx, cy = map(Q, circle["center"])
    radius = Q(circle["radius"])

    def sign(value):
        return (value > 0) - (value < 0)

    if "center" in other:
        x, y = map(Q, other["center"])
        distance2 = (x-cx)**2 + (y-cy)**2
        r = Q(other["radius"])
        return sign(distance2-(radius+r)**2), sign(distance2-(radius-r)**2)
    x, y = map(Q, other["start"])
    u, v = map(Q, other["end"])
    dx, dy = u-x, v-y
    t = ((cx-x)*dx + (cy-y)*dy) / (dx*dx + dy*dy)
    return [sign((x+s*dx-cx)**2 + (y+s*dy-cy)**2 - radius**2)
            for s in (0, 1, max(0, min(t, 1)))]


def selection(start, end, *items):
    reflect = projection(start, end)
    case = dict(start=start, end=end, items=items)
    try:
        result = [{key: list(map(float, reflect(value))) if key != "radius" else value
                   for key, value in item.items()} for item in items]
    except OverflowError:
        return dict(case, refused="range")
    if any("start" in item and item["start"] == item["end"] for item in result):
        return dict(case, refused="collapse")
    if len(items) == 2 and relation(*items) != relation(*result):
        return dict(case, refused="contact")
    return dict(case, result=result)


def commands():
    def circle(x, y, r):
        return dict(center=[x, y], radius=r)

    def line(x, y, u, v):
        return dict(start=[x, y], end=[u, v])

    t, far = 2**45, 2**53
    for slope in (3, 4, 5, 7):
        yield selection([0, 0], [1, slope], circle(t, slope*t, 1))
        yield selection([0, 0], [1, slope], line(t, slope*t, 0, 0))
    yield selection([1, 2], [3, 7], line(-1.125, 2, 7, 5.5))
    yield selection([0, 0], [1, 2], circle(0, 0, 1), line(-2, 1, 2, 1))
    yield selection([t, t+1], [t+1, t+2], circle(0, 0, 1), line(-2, 1, 2, 1))
    axis = ([far, 0], [far, 1])
    yield selection(*axis, line(0, 0, 1, 0))
    yield selection(*axis, circle(5, 7, 1), line(0, 0, 1, 0))
    yield selection(*axis, circle(0, 0, 1), line(1, -1, 1, 1))
    yield selection(*axis, circle(0, 0, 2), line(1.5, -1, 1.5, 1))
    for x in (-2, 1.5, 2, 4):
        yield selection(*axis, circle(0, 0, 1), circle(x, 0, 1))
    yield selection([2**1022, 0], [2**1022, 1], circle(-sys.float_info.max, 0, 1))


if __name__ == "__main__":
    cases = [[a, b, matrix(a, b)] for a, b in axes()]
    print(json.dumps(dict(matrices=cases, commands=list(commands())), allow_nan=False))
