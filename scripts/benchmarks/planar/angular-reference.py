"""High precision cross-check using Chudnovsky and Lambert, independently
of the TypeScript Machin/alternating Taylor implementation. Numerical only.
Run from the repository root with python -B scripts/benchmarks/planar/angular-reference.py.
"""
import json
import random
import subprocess
from decimal import Decimal as D, getcontext

rng = random.Random(260325)
cases = []
for b in (96, 192, 384, 768, 1536, 3072, 6144):
    q = (1 << (b+127)) + 37
    fractions = [(1, q), (q-1, q), (q//2, q), (q//2+1, q), (1, 2), (1, 3), (2, 3)]
    for _ in range(17):
        d = rng.randrange(2, q)
        fractions.append((rng.randrange(1, d), d))
    cases += [(str(n), str(d), b) for n, d in fractions]

js = """
import {halfAngleInterval} from './packages/kjdraw-sdk/src/geometry/angular-interval.js'
import {readFileSync} from 'node:fs'
for (const [n,d,b] of JSON.parse(readFileSync(0,'utf8'))) {
  const a=halfAngleInterval(BigInt(n),BigInt(d),b)
  console.log(a.lo.toString()+' '+a.hi.toString())
}
"""
p = subprocess.run(['node', '--input-type=module', '-e', js],input=json.dumps(cases),
                   text=True,capture_output=True,check=True)
results = p.stdout.splitlines()
assert len(results) == len(cases)


def pi(digits):
    L, K, X, M = 13591409, 6, 1, 1
    S = D(L)
    for i in range(1, digits//14+6):
        M = M*(K**3-16*K)//i**3
        K += 12
        L += 545140134
        X *= -262537412640768000
        S += D(M*L)/D(X)
    return 426880*D(10005).sqrt()/S


def tangent(x, depth):
    t = x*x
    a = D(2*depth+1)
    for k in reversed(range(depth)):
        a = 2*k+1 - t/a
    return x/a


reports = {}
for (n,d,b), result in zip(cases,results):
    digits = b*302//1000 + 140
    if b not in reports:
        getcontext().prec = digits
        quarter = pi(digits)/4
        reports[b] = dict(checked=0, maxWidth=0, decimalDigits=digits)
    x = quarter*D(n)/D(d)
    depth = digits//3+60
    ref = tangent(x,depth)*D(1<<b)
    if not reports[b]['checked']:
        assert abs(ref - tangent(x,depth+30)*D(1<<b)) < D('1e-110')
    lo,hi = map(int,result.split())
    assert D(lo) < ref < D(hi) and hi-lo <= 4, (b,n,d)
    reports[b]['checked'] += 1
    reports[b]['maxWidth'] = max(reports[b]['maxWidth'],hi-lo)
print(json.dumps(reports))
