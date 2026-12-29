"""Local obstruction certificates. Run with Python, z3-solver and Node 24."""
from collections import Counter
from fractions import Fraction as F
from hashlib import sha256
from itertools import product
import json
from pathlib import Path
import shutil
import subprocess
import sys
import z3 as z

if not __debug__ or len(sys.argv) != 2:
    raise SystemExit('python -B algebraic-rank-obstructions.py FRESH.json')
out = Path(sys.argv[1])
if out.exists():
    raise FileExistsError(out)
here = Path(__file__).resolve()
root = here.parents[3]
src = root / 'packages/kjdraw-sdk/src/geometry'
files = [here] + [src / f'{n}.{e}' for n in ('angular-cuts', 'algebraic-boundary',
    'angular-interval', 'planar-certificate', 'arc-certificate') for e in ('ts','js')]


def inventory():
    return {p.name:sha256(p.read_bytes().replace(b'\r\n',b'\n')).hexdigest() for p in files}


before = inventory()
claims, controls = [], []


def prove(name, assumptions, claim, weakened=False):
    s = z.Solver()
    s.set(timeout=5000)
    s.add(*assumptions)
    assert s.check() == z.sat, name
    s.add(z.Not(claim))
    assert s.check() == (z.sat if weakened else z.unsat), name
    if weakened:
        controls.append((name,str(s.model())))
    else:
        claims.append(name)


a,b,c,g,h,i,j,k,l,m,n,u,v = z.Ints('a b c g h i j k l m n u v')
# Consecutive floor ranks a,b,c. Weak ceiling g at the left.
link = [a<=b,b<=c,a<=g,g<=a+1,l<=g,u>=c]
prove('two links',link+[z.Or(b>=a+4,c>=b+4)],l+2<=u)
prove('missing packing',link,l+2<=u,True)
prove('adjacent far',link+[c>=a+4],l+1<=u)
prove('even distance', [k>=1,c>=a+4*k,l<=a+1,u>=c],l+2*k<=u)
prove('odd distance', [k>=1,c>=a+4*k,l<=a+1,u>=c],l+2*k+1<=u)
prove('pair obstruction localization',link+[l>=u],c<=a+1)
prove('strict pair', [l>=u,i>=l,j<=u],i>=j)
prove('weak pair would miss a tie', [l==u,i==l,j==u],i<j,True)
prove('unfenced pair', [a<=b,h>=b,z.Or(b>a,h>b),l<=a,v>=h],l<v)
prove('midpoints must be distinct', [a<=b,h>=b,l<=a,v>=h],l<v,True)
prove('greedy extension', [l<=u,i<u,j==z.If(i+1>l,i+1,l)],
      z.And(j>i,j>=l,j<=u))
prove('prefix expansion', [m==z.If(i>j,i,j)],
      m+1==z.If(i+1>j+1,i+1,j+1))
prove('three crowded rows', [a==0,b==0,c==0,l==0,u==1,v==1,l<v,b<u],
      l+2<=u,True)
# D times pole distance. The gap width is bounded relative to the
# midpoint's distance from the nearer pole and hence from this pole.
D,x,y,w = z.Reals('D x y w')
eps = z.RealVal(1)/2**56
near = [D>=2**96,x>=1+3*eps/4,w>=0,w*2**96<=3*x,y>=x-w]
prove('axis clearance', near,y>1+eps/2)
prove('missing input gap',[x==1,w==0,y==x],y>1+eps/2,True)
prove('special cut distance',[D>=2**96,x>=z.RealVal(1)/(3*2**55)],3*x/4>8/D)

# Independent finite model, all interval choices including empty rows.
def enumerate_domains(floors):
    top=max(floors)+2
    # Midpoints strictly inside their unit rank gaps. A lower fence can
    # exclude the weak floor. An upper fence can exclude the weak ceiling.
    domains = [[(lo,hi) for lo in range(f+2) for hi in range(f,top+1)] for f in floors]
    counts = Counter()
    for rows in product(*domains):
        available = [list(range(lo,hi+1)) for lo,hi in rows]
        # Enumerate reachable final ranks, without calling the greedy rule.
        ends = {-1}
        for slots in available:
            ends = {r for r in slots if any(p<r for p in ends)}
        bad = next((i for i,(l,u) in enumerate(rows) if l>u),None)
        pair = next((i for i in range(len(rows)-1) if rows[i][0]>=rows[i+1][1]),None)
        result = 'single' if bad is not None else 'pair' if pair is not None else 'ok'
        if result=='pair':
            assert floors[pair+1]-floors[pair]<=1
        assert bool(ends)==(result=='ok'), (floors,rows)
        counts[result]+=1
    return counts


families = [(0,0,4),(0,1,5),(0,4,4),(0,4,5),(0,4,8),(0,0,4,4)]
models = {str(f):enumerate_domains(f) for f in families}
# Without the packing premise three rows in the same gap each have
# sites 0 and 1. Every pair fits, but the triple cannot be placed.
assert not any(i<j<k for i,j,k in product(range(2),repeat=3))
assert any(i<j for i,j in product(range(2),repeat=2))


def atan(q):
    s = F()
    for i in range(80):
        s += F((-1)**i,(2*i+1)*q**(2*i+1))
    return s,s+F(1,161*q**161)


p,q = atan(5),atan(239)
pi = (16*p[0]-4*q[1],16*p[1]-4*q[0])
# Exact mathematical parameters of the two public binary64 inputs.
P = F(884279719003555,2**48)
rad = F(5334481812020185,2**147)
deg = F(4775676464344631,2**141)
D = 2**96
Q = 66887831986320740963243483615


def bound(x):
    a,b = x*pi[0],x*pi[1]
    assert 0<a<b<F(1,2**95)
    return a,b/(1-b*b/2)  # sin z <= z, cos z >= 1-z^2/2


ra,rb = bound(rad/(2*P))
da,db = bound(deg/360)
assert F(1,Q)<ra<rb<da<db<F(1,Q-1)
for sign in (1,-1):
    seq = [F(1,Q-i) for i in range(-3,5)]
    if sign<0:
        seq = [(1-t)/(1+t) for t in seq]
    for t in seq:
        assert t.denominator<=D and 1 < D*(t if sign>0 else 1-t) < (2 if sign>0 else 3)
    for a,b in zip(seq,seq[1:]):
        assert a.denominator+b.denominator>D
        assert (b-a)*a.denominator*b.denominator==sign

# Exercise actual split, bracket, joint and fallback on independent
# stationary fences for each endpoint. No synthetic SDK result objects.
code = r"""
import assert from 'node:assert/strict'
import {AngularCuts,RefineAngle,normalizedArcPhase} from './packages/kjdraw-sdk/src/geometry/angular-cuts.js'
const Q=66887831986320740963243483615n,D=1n<<96n
const r=5334481812020185*2**-147,deg=4775676464344631*2**-141
const fence=i=>{
  const q=Q-BigInt(i)
  return {a:q*q-1n,b:0n,r:0n,w:q*q+1n}
}
const stats={single:0,pair:0,ok:0,sync:0,forward:0,reverse:0,deniedAtSplit:0,deniedAtJoint:0}
const ranges=[]
for(let lo=-3;lo<=0;lo++)for(let hi=1;hi<=4;hi++)ranges.push([lo,hi])
const obs=([lo,hi],rev)=>({...fence(rev?hi:lo),extra:[fence(rev?lo:hi)]})
for(const s of [1,-1])for(const rev of [false,true])for(const A of ranges)for(const B of ranges){
  const solutions=[]
  for(let i=A[0]+1;i<A[1];i++)for(let j=B[0]+1;j<B[1];j++)if(i<j)solutions.push([i,j])
  const kind=solutions.length?'ok':(A[0]+1>=A[1]||B[0]+1>=B[1])?'single':'pair'
  stats[kind]++
  const key=degree=>normalizedArcPhase(s*r,degree).toString(16)
  const cuts=new AngularCuts(0,96,0n,0n,1n,undefined,96,true,undefined,
    new Map([[key(),obs(A,rev)],[key(s*deg),obs(B,rev)]]),true)
  let stage='split'
  try {
    const [t]=cuts.split(0,s*r,s*r,rev!==(s<0),rev?s*deg:undefined,rev?undefined:s*deg)
    const [a,b]=rev?[t.end,t.start]:[t.start,t.end]
    stage='joint'
    cuts.resolveJoint([b,a],s>0)
    stage='order'
    assert.equal(cuts.order(b,a),-1)
    const rank=p=>{
      assert.equal(p.u,0n)
      assert.equal(p.v,0n)
      const n=BigInt(s)*p.y,d=p.w+p.x
      assert(n>0n && d>n && d%n===0n)
      const k=d/n
      assert((s>0?k:(k+1n)/(k%2n?2n:1n))<=D)
      return Number(Q-k)
    }
    const i=rank(a),j=rank(b)
    assert(solutions.some(([x,y])=>i===x&&j===y),JSON.stringify({i,j,A,B,s,rev}))
    for(const [p,bounds] of [[a,A],[b,B]]){
      for(const slot of bounds){
        const q=Q-BigInt(slot)
        const fixed={x:q*q-1n,y:2n*q*BigInt(s),w:q*q+1n,u:0n,v:0n,r:0n}
        assert.equal(cuts.order(p,fixed),slot<=0?-1:1)
      }
    }
    const ea=cuts.motionBounds(a),eb=cuts.motionBounds(b)
    if(ea.joint && ea.joint===eb.joint)stats.sync++
    stats[rev?'reverse':'forward']++
  }catch(error){
    if(!(error instanceof RefineAngle) || kind==='ok')throw error
    assert.equal(stage,kind==='single'?'split':'joint')
    stats[kind==='single'?'deniedAtSplit':'deniedAtJoint']++
  }
}
assert.equal(stats.ok,stats.forward+stats.reverse)
assert.equal(stats.single,stats.deniedAtSplit)
assert.equal(stats.pair,stats.deniedAtJoint)
assert(stats.sync>0 && stats.single>0 && stats.pair>0)
console.log(JSON.stringify({node:process.version,stats}))
"""
r = subprocess.run([shutil.which('node') or 'node','--input-type=module'],
                   cwd=root,input=code,text=True,capture_output=True,timeout=90)
if r.returncode:
    raise RuntimeError(r.stderr)
sdk = json.loads(r.stdout)
assert inventory()==before
report = dict(schema='kjdraw.rank-obstructions.v1',sha256LF=before,
              z3=z.get_version_string(),claims=claims,controls=controls,
              models=models,counts=sum(models.values(),Counter()),sdk=sdk)
with out.open('x',encoding='utf8') as stream:
    json.dump(report,stream,indent=2)
    stream.write('\n')
print(len(claims),len(controls),report['counts'],sdk)
