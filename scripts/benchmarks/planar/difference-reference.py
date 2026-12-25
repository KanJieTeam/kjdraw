"""Numerical cross-check of Boolean difference enclosures, with no SDK imports.

Sweep along the original y axis. Integrate circular segments analytically
between consecutive events. This is a high precision regression reference,
not part of the integer proof. Run with the two fresh benchmark reports.
"""
import json
import sys
from collections import Counter
from decimal import Decimal as D, getcontext
from functools import lru_cache
from pathlib import Path

if not __debug__:
    raise RuntimeError("Assertions are required")
getcontext().prec = 100


@lru_cache(maxsize=16384)
def atan(t):
    for _ in range(4):
        t /= 1 + (1 + t*t).sqrt()
    step, value = t, t
    for n in range(1, 48):
        step *= -t*t
        value += step / (2*n + 1)
    return 16 * value


def sqrt(n):
    return max(D(0), n).sqrt()


class Segment:
    def __init__(self, start, end):
        a, b, k = map(D, start)
        u, v, _ = map(D, end)
        self.x, self.y, self.k = -b, a, k
        self.dx, self.dy = b-v, u-a
        if k:
            factor = (1/k-k)/4
            self.cx = -((b+v)/2 + factor*(u-a))
            self.cy = (a+u)/2 - factor*(v-b)
            self.r = sqrt((u-a)**2+(v-b)**2)*(1+k*k)/(4*abs(k))

    def critical(self):
        yield self.x
        if self.k:
            yield self.cx-self.r
            yield self.cx+self.r

    def crossings(self, other):
        # Extra roots outside an arc or segment just partition more finely.
        if not self.k and not other.k:
            det = self.dx*other.dy-self.dy*other.dx
            if det:
                t = ((other.x-self.x)*other.dy-(other.y-self.y)*other.dx)/det
                yield self.x+t*self.dx
        elif not self.k:
            yield from other.crossings(self)
        elif not other.k:
            a = other.dx**2+other.dy**2
            x, y = other.x-self.cx, other.y-self.cy
            b = x*other.dx+y*other.dy
            disc = b*b-a*(x*x+y*y-self.r**2)
            if disc >= 0:
                for d in (-1, 1):
                    yield other.x+other.dx*(-b+d*sqrt(disc))/a
        else:
            x, y = other.cx-self.cx, other.cy-self.cy
            length = sqrt(x*x+y*y)
            if length:
                along = (self.r**2-other.r**2+length**2)/(2*length)
                if abs(along) <= self.r:
                    height = sqrt(self.r**2-along**2)
                    for d in (-1, 1):
                        yield self.cx+(along*x+d*height*y)/length

    def hits(self, x):
        if not self.k:
            if self.dx and 0 < (x-self.x)/self.dx < 1:
                yield self.y+(x-self.x)*self.dy/self.dx, 0
            return
        if abs(x-self.cx) < self.r:
            height = sqrt(self.r**2-(x-self.cx)**2)
            for d in (-1, 1):
                y = self.cy+d*height
                if self.k*(self.dx*(y-self.y)-self.dy*(x-self.x)) <= 0:
                    yield y, d

    @lru_cache(maxsize=32768)
    def integral(self, x, branch):
        if not self.k:
            return self.y*x+self.dy*(x-self.x)**2/(2*self.dx)
        t = min(self.r, max(-self.r, x-self.cx))
        h = sqrt(self.r**2-t*t)
        return self.cy*x+branch*(t*h/2+self.r**2*atan(t/(self.r+h)))


def symmetric_difference(operation, rings):
    edges, cuts = [], set()
    for j, points in enumerate(rings):
        for a, b in zip(points, points[1:]+points[:1]):
            e = Segment(a, b)
            cuts.update(e.critical())
            for _, other in edges:
                cuts.update(e.crossings(other))
            edges.append((min(2, j), e))
    total = D(0)
    cuts = sorted(cuts)
    for left, right in zip(cuts, cuts[1:]):
        if right-left < D('1e-65'):
            continue
        hits = [(y, i, e, k) for i, e in edges for y, k in e.hits((left+right)/2)]
        hits.sort(key=lambda hit: hit[0])
        states = [False]*3
        different = False
        for _, i, edge, k in hits:
            states[i] = not states[i]
            a, b, result = states
            truth = {'union': a or b, 'intersection': a and b, 'difference': a and not b}[operation]
            integral = edge.integral(right, k)-edge.integral(left, k)
            if truth != result:
                if not different:
                    total -= integral
                different = True
            else:
                if different:
                    total += integral
                different = False
        assert not any(states)
    return total


def main(run, proofs):
    data = json.loads(Path(run).read_text(encoding="utf8"))
    check = json.loads(Path(proofs).read_text(encoding="utf8"))
    current = next(r for r in data["reports"] if r["name"] == "kjdraw")
    assert data["fixturesSha256"] == check["fixturesSha256"]
    assert current["wasmSha256"] == check["hashes"]["assets/kjcontour.wasm"]
    assert len(current["rows"]) == len(data["inputs"]) == len(check["rows"]) == 1968
    counts = Counter()
    peak, spread = D(0), D(0)
    for request, result, record in zip(data["inputs"], current["rows"], check["rows"]):
        assert request["id"] == result["id"] == record["id"]
        proof = record["proof"]
        rings = request["contours"]+[r["vertices"] for r in result["engine"]["contours"]]
        area = symmetric_difference(request["operation"], rings)
        if proof["status"] == "verified_exact":
            assert abs(area) < D("1e-52"), (record["id"], area)
            counts["exact"] += 1
            continue
        box = proof["differenceArea"]
        unit = D(2)**box["exponent"]
        lo = D(box["lowerCoefficient"])*unit
        hi = D(box["upperCoefficient"])*unit
        assert 0 <= lo <= area <= hi and area > 0, (record["id"],lo,area,hi)
        peak = max(peak, hi)
        spread = max(spread, hi/area)
        counts["enclosed"] += 1
    print(json.dumps(dict(counts=counts, maximumUpper=float(peak), maximumOverestimate=float(spread))))


if __name__ == "__main__":
    main(*sys.argv[1:])
