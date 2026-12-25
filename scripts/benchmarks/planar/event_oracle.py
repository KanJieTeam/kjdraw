"""Independent 130-digit segment/circle oracle for non-degenerate random pairs.
Run with Python 3 and rustc on PATH. The adapter compiles the production event
module with just the three binary64 vertex fields. Synthetic inputs only.
"""

from pathlib import Path
from tempfile import TemporaryDirectory
import os
from decimal import Decimal as D, getcontext
import random, subprocess, json

getcontext().prec = 130
rng = random.Random(2538901)


def add(p, q):
    return p[0] + q[0], p[1] + q[1]


def diff(p, q):
    return p[0] - q[0], p[1] - q[1]


def mul(a, p):
    return a * p[0], a * p[1]


def ortho(p):
    return -p[1], p[0]


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1]


def cross(a, b):
    return dot(ortho(a), b)


def sq(a):
    return dot(a, a)


def circle(a, b, k):
    v = diff(b, a)
    o = add(mul(D(1) / 2, add(a, b)), mul((1 - k * k) / (4 * k), ortho(v)))
    return o, sq(diff(o, a))


def oracle(pair):
    a, b, c, e = [(D(x), D(y)) for x, y, k in pair]
    k, l = D(pair[0][2]), D(pair[2][2])
    if k and not l:
        return oracle(pair[2:] + pair[:2])
    v = diff(b, a)
    w = diff(e, c)
    if not k and not l:
        den = cross(v, w)
        return [] if not den else [add(a, mul(cross(diff(c, a), w) / den, v))]
    if not k:
        o, r = circle(c, e, l)
        p = add(a, mul(dot(diff(o, a), v) / sq(v), v))
        q = ortho(v)
        t = (r - sq(diff(p, o))) / sq(v)
        axis = v
    else:
        o, r = circle(c, e, l)
        z, s = circle(a, b, k)
        q = diff(o, z)
        p = add(z, mul((sq(q) + s - r) / (2 * sq(q)), q))
        t = (s - sq(diff(p, z))) / sq(q)
        axis = ortho(q)
    if t < 0:
        return []
    if t == 0:
        return [p]
    return [add(p, mul(f * t.sqrt(), axis)) for f in (-1, 1)]


def accepted(a, b, q):
    k = D(a[2])
    a, b = tuple(map(D, a[:2])), tuple(map(D, b[:2]))
    u = diff(b, a)
    return k * cross(u, diff(q, a)) <= 0 if k else 0 <= dot(diff(q, a), u) <= sq(u)


def calc(pair):
    return sorted(
        [
            [float(x), float(y)]
            for x, y in oracle(pair)
            if accepted(pair[0], pair[1], (x, y)) and accepted(pair[2], pair[3], (x, y))
        ]
    )


def bulge():
    return rng.choice([1.0, -1.0, 1e-8, -1e-8, rng.uniform(-1, 1), rng.uniform(-1, 1)])


cases = []
for j in range(12000):
    o = rng.choice([0, 0, 99_000_000])
    s = 2 ** rng.randint(-5, 8)
    pair = []
    for i in range(4):
        k = bulge() if ((i == 0 and j % 3 > 0) or (i == 2 and j % 3 == 2)) else 0.0
        pair.append((o + s * rng.uniform(-50, 50), -o + s * rng.uniform(-50, 50), k))
    cases.append(pair)
data = "".join(" ".join(str(v) for point in r for v in point) + "\n" for r in cases)
with TemporaryDirectory() as tmp:
    exe = Path(tmp) / ("probe.exe" if os.name == "nt" else "probe")
    subprocess.run(
        [
            "rustc",
            "--edition=2021",
            "-O",
            str(Path(__file__).with_name("event_probe.rs")),
            "-o",
            str(exe),
        ],
        check=True,
    )
    rows = list(
        map(
            json.loads,
            subprocess.run(
                [str(exe)], input=data, text=True, capture_output=True, check=True
            ).stdout.splitlines(),
        )
    )
assert len(rows) == len(cases)
counts = [0, 0, 0]
bad = []
for i, pair in enumerate(cases):
    expected = calc(pair)
    counts[len(expected)] += 1
    if expected != rows[i]:
        bad.append([i, pair, expected, rows[i]])
print(
    "n",
    len(rows),
    "counts",
    counts,
    "mismatches",
    len(bad),
    "refused",
    rows.count(None),
)
if bad:
    print(bad[:2])
assert not bad
