"""Check the Rust arc broad phase against exact circle extrema on synthetic inputs.

Run with Python 3.9+ and rustc. The two functions come from the working tree.
Only the three scalar vertex fields and the binary test harness are supplied here.
"""

import argparse
from collections import Counter
from hashlib import sha256
import json
from math import inf, isfinite, ldexp, nextafter
import os
from pathlib import Path
import random
import struct
import subprocess
from tempfile import TemporaryDirectory


SOURCE = Path("runtime/kjcore-rs/crates/kjcontour-wasm/src/offset_guard/junction.rs")
HARNESS = """
use std::io::{Read, Write};
struct PlineVertex { x: f64, y: f64, bulge: f64 }
fn main() {
    let mut bytes = Vec::new();
    std::io::stdin().read_to_end(&mut bytes).unwrap();
    let mut out = Vec::new();
    let mut previous = None;
    for data in bytes.chunks_exact(40) {
        let at = |i: usize| f64::from_le_bytes(data[8*i..8*i+8].try_into().unwrap());
        let a = PlineVertex { x: at(0), y: at(1), bulge: at(4) };
        let b = PlineVertex { x: at(2), y: at(3), bulge: 0. };
        let bounds = arc_bounds(a, b);
        out.push(bounds.is_some() as u8);
        out.push(separated(previous, bounds) as u8);
        previous = bounds;
        for x in bounds.unwrap_or([0.; 4]) { out.extend_from_slice(&x.to_le_bytes()); }
    }
    std::io::stdout().write_all(&out).unwrap();
}
"""


def sign(x):
    return (x > 0) - (x < 0)


def surd(x, u, r):
    """Exact sign of x + u sqrt(r) for positive r."""
    if not u:
        return sign(x)
    if x*u >= 0:
        return sign(u)
    return sign(x)*sign(x*x - u*u*r)


def extrema(row, box):
    # Lift endpoints and proposed bounds to a common dyadic grid.
    assert all(map(isfinite, box)), (row, box)
    pairs = [float(v).as_integer_ratio() for v in (*row[:4], *box)]
    unit = max(d for _, d in pairs)
    x, y, a, b, left, low, right, high = (n*(unit//d) for n, d in pairs)
    assert left <= min(x, a) and max(x, a) <= right, (row, box)
    assert low <= min(y, b) and max(y, b) <= high, (row, box)
    if not row[4]:
        return 0
    p, q = float(row[4]).as_integer_ratio()
    dx, dy = a-x, b-y
    w = 4*abs(p)*q
    cx = (x+a)*(w//2) - sign(p)*dy*(q*q-p*p)
    cy = (y+b)*(w//2) + sign(p)*dx*(q*q-p*p)
    r = (cx-w*x)**2 + (cy-w*y)**2
    assert r > 0 and r == (cx-w*a)**2 + (cy-w*b)**2
    count = 0
    # Axis extremum = ((cx,cy) + (u,v)*sqrt(r))/w. Keep the correct
    # side of the oriented chord. A zero determinant includes the tip.
    for u, v in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
        side = surd(dx*(cy-w*y) - dy*(cx-w*x), dx*v-dy*u, r)
        if sign(p)*side > 0:
            continue
        count += 1
        assert surd(cx-w*left, u, r) >= 0 and surd(cx-w*right, u, r) <= 0, (row, box)
        assert surd(cy-w*low, v, r) >= 0 and surd(cy-w*high, v, r) <= 0, (row, box)
    return count


def arcs():
    tiny = 2.**-1074
    big = float.fromhex('0x1.fffffffffffffp+1023')
    ks = [tiny, 2**-1022, 2**-90, 2**-54, 2**-48, .125, .5,
          nextafter(1., 0.), 1., nextafter(1., inf), 2., 1e6]
    for e in [-1074, -1073, -1069, -1022, -880, -150, -54, -1, 0, 10, 25, 500, 998]:
        h = 2.**e
        for path in [(0, 0, 0, h), (0, h, h, 0), (-h, -h, h, h),
                     (h, 0, -h, 0), (h, -h, 7*h, -8*h), (0., -h, 9*h, 4*h)]:
            for k in ks:
                yield (*path, k)
                yield (*path, -k)
    for a in [tiny, 2**-1022, 2**-500, 1e-30, .1, 1., 2**20, 9e7, 999999999., 2**500, 2**1022]:
        for sy in (1, -1):
            for v in (sy*a, sy*1., sy*tiny, 0.):
                for x, y in [(nextafter(a, 0), nextafter(v, -inf)), (nextafter(a, inf), v),
                             (a, nextafter(v, inf)), (-a, v)]:
                    for k in ks:
                        yield a, v, x, y, k
                        yield a, v, x, y, -k
    for k in ks:
        yield big, big, -big, -big, k
        yield -big, 0, big, 0, k
        yield big, 1., nextafter(big, 0), 0., k
    rng = random.Random(882163)
    exponents = [-1073, -1060, -1021, -520, -100, -1, 2, 24, 28, 500, 995]
    for i in range(18000):
        e = rng.choice(exponents)
        x, y, a, b = (ldexp(rng.uniform(-1.99, 1.99), e) for _ in range(4))
        if i % 7 == 0:
            a = nextafter(x, inf)
        if i % 9 == 0:
            y = nextafter(b, -inf)
        if i % 5 == 0:
            y = ldexp(rng.uniform(-1.99, 1.99), rng.choice(exponents[:5] + [1, 25, 500, 995]))
        k = rng.choice([rng.choice(ks), rng.random(), ldexp(rng.uniform(1., 1.999), -rng.randint(1, 1074))])
        if (x, y) != (a, b):
            yield x, y, a, b, k*rng.choice([-1, 1])


def contacts():
    # Center (7/4, 6), radius 25/4. Reflect the arc in its horizontal
    # tangent at (7/4, -1/4). The line spans that same interior point.
    for e in [-1072, -1060, -1022, -512, -80, -10, 0, 8, 18, 500, 995]:
        for sx, sy in [(1, 1), (-1, 1), (1, -1), (-1, -1)]:
            for swap in [False, True]:
                def point(x, y):
                    p = (ldexp(sx*x, e), ldexp(sy*y, e))
                    return p[::-1] if swap else p

                for rev in [False, True]:
                    def arc(x, y, a, b, k):
                        h = sx*sy*(-k if swap else k)
                        p, q = point(x, y), point(a, b)
                        return (*q, *p, -h) if rev else (*p, *q, h)

                    first = arc(0, 0, 8, 6, .5)
                    for other in [arc(0, -.5, 8, -6.5, -.5), arc(1, -.25, 3, -.25, 0)]:
                        yield first, other, False
                        yield other, first, False
    for k in [0., .5, 1., -1.]:
        for t in [0., .5, 1., -1.]:
            yield (0, 0, 1, 1, k), (5, 4, 7, 6, t), True
    for k in [inf, -inf, float('nan'), nextafter(1., inf), 1e6]:
        for t in [0., 1.]:
            yield (20, 40, 45, 55, t), (0, 1, 10, 1, k), None


def run(exe, rows):
    data = b''.join(struct.pack('<5d', *row) for row in rows)
    out = subprocess.run([exe], input=data, stdout=subprocess.PIPE, check=True).stdout
    assert len(out) == len(rows)*34
    return iter(struct.iter_unpack('<BB4d', out))


def main():
    if not __debug__:
        raise RuntimeError("Run without Python optimization so all assertions are checked")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path(__file__).resolve().parents[3]/SOURCE)
    text = parser.parse_args().source.read_text(encoding='utf-8')
    start = text.index('fn arc_bounds(')
    source = text[start:text.index('fn certify(', start)]
    counts = Counter()
    with TemporaryDirectory() as folder:
        root = Path(folder)
        rs = root/'probe.rs'
        exe = root/('probe.exe' if os.name == 'nt' else 'probe')
        rs.write_text(HARNESS + source, encoding='utf-8')
        subprocess.run(['rustc', '--edition=2021', '-O', rs, '-o', exe], cwd=root, check=True)
        rows = list(arcs())
        for row, (ok, _, *box) in zip(rows, run(exe, rows)):
            if ok:
                assert abs(row[4]) <= 1
                counts['extrema'] += extrema(row, box)
                counts['bounded'] += 1
            else:
                assert abs(row[4]) > 1 or max(map(abs, row)) > 2**1023, row
                counts['fallback'] += 1
        pairs = list(contacts())
        replies = run(exe, [r for a, b, _ in pairs for r in (a, b)])
        for a, b, expected in pairs:
            ok, _, *first = next(replies)
            valid, separate, *second = next(replies)
            assert bool(separate) == bool(expected), (a, b)
            if expected is None:
                assert ok and not valid
                counts['uncertain'] += 1
            else:
                assert ok and valid
                extrema(a, first)
                extrema(b, second)
                counts['apart' if expected else 'tangent'] += 1
    print(json.dumps(dict(counts, source_sha256=sha256(source.encode()).hexdigest()), sort_keys=True))


if __name__ == '__main__':
    main()
