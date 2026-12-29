"""Coupled contacts across two circles and finite walls. Run python -B SCRIPT FRESH.json [--previous CHECKOUT]."""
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
parser.add_argument("--previous", type=Path, help="Replay the previous angle modules")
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
    for name in ("angular-cuts.js", "angular-interval.js", "algebraic-boundary.js", "network-motion.js",
                 "network-contact.js", "network-sweep.js", "network-order.js", "network-source.js"):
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


Y = F(6.2576854555107035e-37)
offset = F(2*R*r)
bottom = 1404464416988540
assert signs(bottom) == [-1]*4+[1]*8


def xy(t):
    return -2*R*t*t/(1+t*t), 2*R*t/(1+t*t)


def carrier(t):
    # The near common support root C has equal physical chart parameter
    # on both arcs. A rises from -offset, B falls from Y. Their separation
    # increases in t. The only other root is on the far half, x < -R.
    _, v = xy(t)
    if isinstance(t, arb):
        return 2*v-arb(float(Y))-arb(float(offset))
    return 2*v-Y-offset


def wall_side(t, A, second=False):
    x, v = xy(t)
    origin = Y if second else -offset
    if isinstance(t, arb):
        origin = arb(float(origin))
    y = origin-v if second else origin+v
    x0 = -F(A, 2**90)
    x1 = F(10**15, 2**35)
    y0 = -offset/2
    if isinstance(t, arb):
        x0, x1, y0 = (arb(float(z)) for z in (x0, x1, y0))
    return (x1-x0)*(y-y0)+(x-x0)*y0


def sign(v):
    assert v > 0 or v < 0
    return 1 if v > 0 else -1


# In increasing t, tips = [t-4,...,t0,s,e,t1,...,t5].
# C is between t0 and s. The optional bottom wall V meets A between
# t-1 and t0, and B between e and t1. Upper walls U meet A between
# e and t1 or after one or two sites. B's residual strictly decreases
# over the wall's entire x-range: t<1/2 there and slope<1/2.
assert [sign(carrier(t)) for t in tips] == [-1]*5+[1]*7
assert [sign(wall_side(t, bottom, True)) for t in tips] == [1]*7+[-1]*5
for n, A in enumerate(hi[:3]):
    assert [sign(wall_side(t, A)) for t in tips] == [-1]*(7+n)+[1]*(5-n)
    assert wall_side(arb(0), A, True)>0 and wall_side(tips[4], A, True)<0
for A in (bottom, *hi[:3]):
    assert -F(A,2**90)>xy(F(1,2))[0] and offset < F(10**15,2**35)

# First arc A spans s to e. B is remote, covers C, or starts at s/e
# and goes away from C. A mobile B may move to t1 to free C for A.
# With V present the B endpoint must stay below its V root to preserve
# the transversal cut, so B must cover C at 96 bits. Then A needs two
# sites above C. Full support order requires both to avoid C.
def classify(kind, n, contact):
    fixed = kind == "active" or contact == "support"
    if kind == "forced" and contact == "support":
        return None
    if fixed or kind == "forced":
        if n < 2:
            return None
        pair = [1, 2]
    else:
        pair = [-1, 0] if not n else [0, 1]
    if kind == "forced":
        b = 0
    elif kind in ("mobile", "degree"):
        b = 1
    else:
        b = None
    return pair, b


def check_positions(case, contact, a0, a1, b):
    assert 0<a0<a1<F(1, 2)
    kind, upper = case["kind"], hi[case["n"]]
    assert wall_side(a1, upper)<0
    if b is not None:
        assert 0<b<F(1, 2) and wall_side(b, upper, True)<0
    if kind=="forced":
        assert wall_side(a0, bottom)>0 and wall_side(b, bottom, True)>0
    clear_a = carrier(a0)>0
    clear_b = kind=="remote" or (b is not None and carrier(b)>0)
    if contact=="support":
        assert clear_a and (b is None or clear_b)
    else:
        assert clear_a or clear_b


def example(kind, n, sy, reverse, extra, fan=False):
    factor = 2**-120 if reverse else 1
    m = float(offset)
    a = dict(center=[-R,-m,0],radius=R,startAngle=r,endAngle=r,endAngleDegrees=deg,clockwise=False)
    b = dict(center=[-R,float(Y),0],radius=R,startAngle=-r,endAngle=-math.pi/2,clockwise=True)
    if kind=="remote":
        b.update(startAngle=math.pi/2,endAngle=math.pi,clockwise=False)
    elif kind=="active":
        b.update(startAngle=0)
    elif kind=="degree":
        b.update(startAngleDegrees=-deg)
    shapes = [a,b]
    walls = [hi[n],bottom] if kind=="forced" else [hi[n]]
    if fan:
        # Four additional upper walls. All share their right endpoint.
        # Over the tiny moving neighborhood the wall height increases
        # strictly with A. The original wall remains the binding one.
        assert kind in ("mobile","forced")
        for upper in (hi[n]+5,hi[n]+17,hi[n]+29,hi[n]+49):
            assert signs(upper) == signs(hi[n])
            assert wall_side(tips[4],upper,True)<0
            walls.append(upper)
    for A in walls:
        line = wall(A)
        line["start"][1] = -m/2
        line["end"][1] = 0
        shapes.append(line)
    # A separate stationary quarter below A shares its exact axial tip
    # with two finite segments. The vertical segment is tangent at its
    # endpoint. All lie below the walls, B and A's moving tips.
    if extra:
        shapes.extend([dict(center=[-R,-m,0],radius=R,startAngle=0,endAngle=-math.pi/2,clockwise=True),
                       dict(start=[0,-m,0],end=[0,-R/2,0],bulge=0),
                       dict(start=[0,-m,0],end=[R/2,-m,0],bulge=0)])
    for shape in shapes:
        for label in ("center", "start", "end"):
            if label in shape:
                x, y, _ = shape[label]
                shape[label] = [x*factor, sy*y*factor, 0]
        if "radius" in shape:
            shape["radius"] *= factor
            for k in ("startAngle", "endAngle", "startAngleDegrees", "endAngleDegrees"):
                if k in shape:
                    shape[k] *= sy
            if reverse:
                shape["startAngle"],shape["endAngle"] = shape["endAngle"],shape["startAngle"]
                if "startAngleDegrees" in shape:
                    shape["endAngleDegrees"] = shape.pop("startAngleDegrees")
                elif "endAngleDegrees" in shape:
                    shape["startAngleDegrees"] = shape.pop("endAngleDegrees")
            if reverse != (sy<0):
                shape["clockwise"] = not shape["clockwise"]
        elif reverse:
            shape["start"], shape["end"] = shape["end"], shape["start"]
    count = {"active":(7,5),"forced":(8,6)}.get(kind,(6,3))
    return dict(input=shapes[::-1] if reverse else shapes, kind=kind, n=n, sy=sy, reverse=reverse,
                counts=[count[0]+4*extra+4*fan,count[1]+3*extra+4*fan,1], extra=extra, fan=fan)


cases = [example(*p) for p in product(("mobile","degree","forced","remote","active"),(1,0,2),
                                      (1,-1),(False,True),(False,True))]
cases.extend(example(kind,n,sy,reverse,False,True) for kind,n,sy,reverse in
             product(("mobile","forced"),(0,1,2),(1,-1),(False,True)))
for case in cases:
    for contact in ("occupied","support"):
        assignment = classify(case["kind"],case["n"],contact)
        if assignment is None:
            continue
        indices, b = assignment
        check_positions(case, contact, *[positions[i] for i in indices], None if b is None else positions[b])
        case[contact] = assignment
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
for (const [id,{input,counts,extra,reverse}] of cases.entries()) {
  for(const bits of [96,192])for(const angularContacts of ['occupied','support']){
    let first
    for(const run of [plain,audit]){
      const row={id,bits,contact:angularContacts,api:run===plain?'plain':'audit'}
      try {
        const result=await run(input,{angularWitness:'compact',maxAngularBits:bits,angularContacts})
        const g=result.network??result
        assert.deepEqual([g.points.length,g.edges.length,g.faces.length],counts)
        assert.equal(g.angularContacts,angularContacts==='support'?undefined:'occupied')
        if(extra){
          const end=id=>{
            const source=reverse?input.length-1-id:id
            const edges=g.edges.filter(e=>e.uses.some(u=>u.source===source))
            assert.equal(edges.length,1)
            const edge=edges[0]
            return edge.uses[0].reverse!==reverse?edge.to:edge.from
          }
          const n=input.length
          assert.equal(end(n-3),end(n-2))
          assert.equal(end(n-3),end(n-1))
        }
        row.graph={exponent:g.exponent,bounds:g.angleBounds,points:g.points}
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
assert len(report["rows"]) == 8*len(cases)
summary = Counter()
for row in report["rows"]:
    case = cases[row["id"]]
    contact, bits = row["contact"], row["bits"]
    feasible = bits == 192 or contact in case
    if "refusal" in row:
        summary[contact + ("AvoidableRefusal" if feasible else "NecessaryRefusal")] += 1
        continue
    assert feasible, row
    summary[contact+"Accepted"+str(bits)] += 1
    g = row.pop("graph")
    sy, reverse = case["sy"], case["reverse"]
    bounds = {b["source"]: b for b in g["bounds"]}
    def recover(i, label):
        idx = len(case["input"])-1-i if reverse else i
        arc = case["input"][idx]
        bound = bounds[idx]
        if reverse:
            label = "end" if label=="start" else "start"
        p = g["points"][bound[label]]
        assert int(p["u"])==int(p["v"])==0 and int(p["w"])>0
        scale = F(2)**g["exponent"]/int(p["w"])
        px, py = int(p["x"])*scale, int(p["y"])*scale
        sign_y = sy if i==0 else -sy
        x = px/F(arc["radius"])
        y = sign_y*(py-F(arc["center"][1]))/F(arc["radius"])
        assert x*x+y*y+2*x==0
        t = y/(2+x)
        cap = bound.get(label+"Bits",bound["bits"])
        assert cap <= bits and local(t,sign_y).denominator<=2**cap
        t0 = e if label+"AngleDegrees" in arc else s
        assert abs(local(t0,sign_y)-local(arb(t.numerator)/t.denominator,sign_y)) < arb(4)/2**cap
        return t
    a0,a1 = recover(0,"start"),recover(0,"end")
    b = recover(1,"start") if case["kind"] not in ("remote","active") else None
    check_positions(case,contact,a0,a1,b)
    row["physical"] = [str(a0),str(a1),str(b) if b else None]

assert inventory() == before
with args.report.open("x", encoding="utf8") as stream:
    json.dump(dict(schema="kjdraw.contact-walls.v1",sha256LF=before,cases=cases,arbBits=ctx.prec,
                   previous=bool(prior),summary=summary,flint=flint.__version__,
                   chain={i:str(p) for i,p in positions.items()},**report),stream,indent=2)
print(dict(summary))
assert summary["occupiedAccepted192"] == summary["supportAccepted192"] == 288
assert summary["supportAccepted96"] == 72 and summary["supportNecessaryRefusal"] == 216
assert summary["occupiedNecessaryRefusal"] == 80
assert summary["occupiedAvoidableRefusal"] == (80 if prior else 0)
