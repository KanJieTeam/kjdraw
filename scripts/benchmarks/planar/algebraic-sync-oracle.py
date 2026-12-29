"""Joint compact placement across fixed events. Run python -B SCRIPT FRESH.json [--previous CHECKOUT]."""
import argparse
from collections import Counter
from fractions import Fraction as F
from hashlib import sha256
from itertools import product
import json
import math
from pathlib import Path
import shutil
import subprocess

import flint
from flint import arb, ctx

if not __debug__:
    raise SystemExit("Enable Python assertions")
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("report", type=Path)
parser.add_argument("--previous", type=Path, help="Replay the pre-synchronization angle modules")
args = parser.parse_args()
ctx.prec = 640
R = 2**28
D = 2**96
r = math.ldexp(5334481812020185, -147)
deg = math.ldexp(4775676464344631, -141)
assert deg*math.pi/180 == r
q = 66887831986320740963243483615
here = Path(__file__).resolve()
root = here.parents[3]
sdk = root / "packages/kjdraw-sdk/src"
geom = sdk / "geometry"
files = [here, sdk / "index.js", sdk / "planar-contours.js"]
files.extend(geom / (name + "." + ext) for ext in ("js", "ts")
             for name in ("angular-cuts", "angular-interval", "algebraic-boundary", "network-motion",
                          "network-contact", "network-sweep", "network-order", "arc-certificate"))
prior = {}
if args.previous:
    for name in ("angular-cuts.js", "angular-interval.js", "algebraic-boundary.js", "network-motion.js"):
        prior[(geom / name).as_uri()] = args.previous.resolve() / "packages/kjdraw-sdk/src/geometry" / name


def inventory():
    def digest(p):
        return sha256(p.read_bytes().replace(b"\r\n", b"\n")).hexdigest()
    return {**{p.name: digest(p) for p in files}, **{"previous/" + p.name: digest(p) for p in prior.values()}}


before = inventory()
lo = [1404464416988700, 1404464416988300, 1404464416987800, 1404464416987300, 1404464416986700]
hi = [1404464416989000, 1404464416989400, 1404464416989900, 1404464416990500, 1404464416991100]
positions = {i: F(1, q-i) for i in range(-4, 6)}
s = (arb(r)*arb.pi()/(2*arb(math.pi))).tan()
e = (arb(deg)*arb.pi()/360).tan()
tips = [arb(1)/(q-i) for i in range(-4, 1)] + [s, e] + [arb(1)/(q-i) for i in range(1, 6)]
assert all(l < u for l, u in zip(tips, tips[1:]))


def local(t, sy):
    return t if sy > 0 else (1-t)/(1+t)


# Check both circular charts independently. Consecutive reduced fractions
# p/q and u/v with q*u-p*v = 1 exclude any interior n/d of order D:
# d = v*(q*n-p*d) + q*(u*d-v*n) >= v+q > D.
for sy in (1, -1):
    chain = sorted(local(t, sy) for t in positions.values())
    for left, right in zip(chain, chain[1:]):
        assert left.denominator*right.numerator-left.numerator*right.denominator == 1
        assert max(left.denominator, right.denominator) <= D < left.denominator+right.denominator
    # All candidates and true endpoints are inside one dyadic output cell.
    cell = chain[0]*D // 1
    assert F(cell, D) < chain[0] < chain[-1] < F(cell+1, D)


def wall(A):
    return dict(start=[-A/2**90, R*r, 0], end=[10**15/2**35, 2*R*r, 0], bulge=0)


def signs(A):
    line = wall(A)
    x0, y0, _ = map(arb, line["start"])
    x1, y1, _ = map(arb, line["end"])
    assert x0 < x1 and y0 < y1
    out = []
    for t in tips:
        # Over the quadrant x decreases and y increases. The increasing
        # residual and the x range place a unique root on each segment.
        x = -2*R*t*t/(1+t*t)
        y = 2*R*t/(1+t*t)
        assert x0 < x < x1
        v = (x1-x0)*(y-y0)-(y1-y0)*(x-x0)
        assert v > 0 or v < 0
        out.append(1 if v > 0 else -1)
    return out


for n in range(5):
    assert signs(lo[n]) == [-1]*(5-n)+[1]*(7+n)
    assert signs(hi[n]) == [-1]*(7+n)+[1]*(5-n)


def example(left, right, sy, reverse, translated):
    # Ordered parameter interpolation keeps both tips in the same open
    # root interval. The difference is a convex combination of two
    # strictly positive gaps. With fewer than two rationals the order
    # cannot be realized. Strict disjoint hulls require a site on each
    # side, since s and e lie in the same denominator-bounded gap.
    sites = [str(positions[i]) for i in range(1-left, right+1)]
    shift = -R*r if translated else 0
    scale = 2**-200 if translated else 1

    def point(p):
        x, y, _ = p
        target = [x*scale, sy*(y+shift)*scale, 0]
        assert F(target[0]) == F(x)*F(scale) and F(target[1]) == sy*(F(y)+F(shift))*F(scale)
        return target

    arc = dict(center=point([-R, 0, 0]), radius=R*scale, startAngle=sy*r, endAngle=sy*r,
               clockwise=(sy < 0) != reverse)
    arc["startAngleDegrees" if reverse else "endAngleDegrees"] = sy*deg
    lines = []
    for A in (lo[left], hi[right]):
        line = wall(A)
        start, end = point(line["start"]), point(line["end"])
        lines.append(dict(start=end if reverse else start, end=start if reverse else end, bulge=0))
    return dict(input=lines[::-1]+[arc] if reverse else [arc]+lines, left=left, right=right,
                sy=sy, reverse=reverse, translated=translated, admissible=sites,
                orderedFeasible=len(sites) >= 2, strictHullFeasible=bool(left and right))


profiles = [(0, 2), (0, 1), (0, 0), (0, 4), (1, 0), (2, 0), (4, 0), (1, 1), (3, 3)]
cases = [example(l, h, sy, reverse, translated) for (l, h), sy, reverse, translated
         in product(profiles, (1, -1), (False, True), (False, True))]
# Preserve the two original inputs verbatim as the first orbit members.
for i, A in ((0, 1404464416989900), (8, 1404464416989400)):
    assert cases[i]["input"] == [dict(center=[-R, 0, 0], radius=R, startAngle=r, endAngle=r,
                                      endAngleDegrees=deg, clockwise=False),
                                 wall(1404464416988700), wall(A)]
js = """
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const {prior,cases}=JSON.parse(readFileSync(0,'utf8'))
const loaded=new Set()
if(Object.keys(prior).length)registerHooks({load(url,context,next){
  if(!Object.hasOwn(prior,url))return next(url,context)
  loaded.add(url)
  return {format:'module',shortCircuit:true,source:readFileSync(prior[url],'utf8')}
}})
const {computeAuditedAlgebraicNetwork:audit,computeAlgebraicNetwork:plain}=await import('./packages/kjdraw-sdk/src/index.js')
assert.equal(loaded.size,Object.keys(prior).length)
const rows=[]
for (const [id,{input}] of cases.entries()) {
  for(const bits of [96,192]){
    let first
    for(const run of [plain,audit]){
      const row={id,bits,api:run===plain?'plain':'audit'}
      try {
        const result=await run(input,{angularWitness:'compact',maxAngularBits:bits})
        const g=result.network??result
        assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[5,3,1])
        assert.equal(g.angleBounds.length,1)
        const {start,end,source}=g.angleBounds[0]
        const directed=new Map()
        for(const edge of g.edges){
          assert.equal(edge.uses.length,1)
          const use=edge.uses[0]
          directed.set(use.source,use.reverse?[edge.to,edge.from]:[edge.from,edge.to])
        }
        assert.deepEqual([...directed.keys()].sort(),[0,1,2])
        assert.deepEqual(directed.get(source),[start,end])
        const [line1,line2]=[0,1,2].filter(id=>id!==source).map(id=>directed.get(id))
        const common=source===0?1:0
        assert.equal(line1[common],line2[common])
        assert.equal(new Set([start,end,...line1,...line2]).size,5)
        assert.equal(g.faces[0].shell,null)
        assert.equal(g.faces[0].holes.length,2)
        row.graph={exponent:g.exponent,bound:g.angleBounds[0],tips:[g.points[start],g.points[end]]}
      }catch(error){
        if(error.details?.status!=='refused'||error.details?.code!=='precision_exhausted')throw error
        row.refusal=error.details
      }
      if(first)assert.deepEqual(first.graph,row.graph)
      else first=row
      rows.push(row)
    }
  }
}
console.log(JSON.stringify({node:process.version,rows}))
"""
payload = dict(prior={url: str(path) for url, path in prior.items()}, cases=cases)
out = subprocess.run([shutil.which("node") or "node", "--input-type=module", "-e", js],
                     input=json.dumps(payload), text=True, stdout=subprocess.PIPE, cwd=root, check=True)
report = json.loads(out.stdout)
assert len(report["rows"]) == 4*len(cases)
summary = Counter()
for row in report["rows"]:
    case = cases[row["id"]]
    if "refusal" in row:
        assert row["bits"] == 96 and not case["strictHullFeasible"], row
        summary["orderedRefusal" if case["orderedFeasible"] else "necessaryRefusal"] += 1
        continue
    if row["bits"] == 96:
        assert case["orderedFeasible"], row
        summary["strictAccepted" if case["strictHullFeasible"] else "orderedAccepted"] += 1
    else:
        summary["largerAccepted"] += 1
    g = row.pop("graph")
    sy, reverse = case["sy"], case["reverse"]
    arc, lower, upper = case["input"][::-1] if reverse else case["input"]
    radius = F(arc["radius"])
    last = F(0)
    row["physical"] = []
    bound = g["bound"]
    assert bound["source"] == (2 if reverse else 0)
    labels = [("start", g["tips"][0]), ("end", g["tips"][1])]
    for label, p in labels[::-1] if reverse else labels:
        assert int(p["u"]) == int(p["v"]) == 0 and int(p["w"]) > 0
        scale = F(2)**g["exponent"]/int(p["w"])
        px, py = int(p["x"])*scale, int(p["y"])*scale
        x = px/radius
        y = sy*(py-F(arc["center"][1]))/radius
        assert x*x+y*y+2*x == 0
        t = y/(2+x)
        cap = bound.get(label+"Bits", bound["bits"])
        assert last < t < 1 and cap <= row["bits"] and local(t, sy).denominator <= 2**cap
        t0 = s if not row["physical"] else e
        represented = arb(t.numerator)/t.denominator
        assert abs(local(t0, sy)-local(represented, sy)) < arb(4)/2**cap
        if row["bits"] == 96:
            assert str(t) in case["admissible"]
        last = t
        row["physical"].append(str(t))
        for i, line in enumerate((lower, upper)):
            x0, y0, _ = map(F, line["start"])
            x1, y1, _ = map(F, line["end"])
            assert (-1)**(i+reverse)*sy*((x1-x0)*(py-y0)-(y1-y0)*(px-x0)) > 0
assert summary["largerAccepted"] == 144 and summary["necessaryRefusal"] == 48
assert summary["strictAccepted"] == 32
assert inventory() == before
with args.report.open("x", encoding="utf8") as stream:
    json.dump(dict(schema="kjdraw.joint-sync.v1", sha256LF=before, cases=cases, arbBits=ctx.prec,
                   previous=bool(prior), summary=summary, flint=flint.__version__,
                   chain={i: str(p) for i, p in positions.items()},
                   signs={str(A): signs(A) for A in lo+hi}, **report), stream, indent=2)
print(dict(summary))
assert summary["orderedRefusal"] == (64 if prior else 0)
