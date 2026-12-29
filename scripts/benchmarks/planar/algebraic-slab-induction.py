"""Open-domain adjacency induction and delayed-contact replay. Node 24, Acorn, z3-solver."""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys
import z3 as z


def need(ok, msg):
    if not ok:
        raise AssertionError(msg)


here = Path(__file__).resolve()
repo = here.parents[3]
geo = repo / "packages/kjdraw-sdk/src/geometry"
files = [here]+[geo/(name+"."+ext) for name in ("network-sweep","network-order","network-contact")
                for ext in ("js","ts")]


def hashes():
    return {f.name: hashlib.sha256(f.read_bytes().replace(b"\r\n", b"\n")).hexdigest() for f in files}


initial = hashes()
horn_checks = {}


def horn(mode):
    # A path of adjacent certificates, each potentially issued at a
    # different probe. Every edge is directed from the lower branch.
    # Query x and endpoint heights are arbitrary, even outside the path.
    fp = z.Fixedpoint()
    fp.set(engine="spacer", timeout=10000)
    R = z.RealSort()
    path = z.Function("path", R,R,R,R,R,z.BoolSort())
    edge = z.Function("edge", R,R,R,R,R,z.BoolSort())
    bad = z.Function("bad",z.BoolSort())
    fp.register_relation(path,edge,bad)
    L,H,l,h,q,x,u,v,y,w = z.Reals("L H l h q x u v y w")
    fp.declare_var(L,H,l,h,q,x,u,v,y,w)
    # External analytic lemma: ordered values at q plus no roots in
    # (l,h) rule out equality or reversal at any x strictly inside.
    inside = z.And(l<x,x<h)
    accepted = z.Implies(inside, y<w)
    if mode == "allow tangencies":
        accepted = z.Implies(inside,y<=w)
    if mode == "only inspect forward":
        accepted = z.Implies(z.And(inside,x>=q), y<w)
    fp.rule(edge(l,h,x,y,w),z.And(l<q,q<h,accepted))
    fp.rule(path(l,h,x,y,w),edge(l,h,x,y,w))
    lower,upper = z.If(L>l,L,l),z.If(H<h,H,h)
    if mode == "drop previous expiry":
        upper = h
    fp.rule(path(lower,upper,x,u,w),
            z.And(path(L,H,x,u,v),edge(l,h,x,v,w),lower<upper))
    fp.rule(bad(),z.And(path(L,H,x,u,v),L<x,x<H,u>=v))
    result=fp.query(bad())
    need(result==(z.unsat if mode=="strict" else z.sat),(mode,result,fp.reason_unknown()))
    horn_checks[mode]={"counterexample":str(result),"answer":str(fp.get_answer())}


for mode in ("strict","allow tangencies","only inspect forward","drop previous expiry"):
    horn(mode)


proofs,controls=[],[]


def prove(name,premise,claim,fault=False):
    solver=z.Solver()
    solver.set(timeout=5000)
    solver.add(*premise)
    need(solver.check()==z.sat,("empty premise",name))
    solver.add(z.Not(claim))
    result=solver.check()
    need(result==(z.sat if fault else z.unsat),(name,result,solver.reason_unknown()))
    row={"name":name,"counterexample":str(result)}
    if fault:
        row["model"]=str(solver.model())
    (controls if fault else proofs).append(row)


n,k,i,j=z.Ints("n k i j")
# Lift desired consecutive output ranks back to the previous word.
old=lambda a:a+z.If(a>=k,1,0)
a,b=old(i),old(i+1)
erase=[0<=k,k<n,0<=i,i+1<n-1]
prove("erase gap provenance",erase,z.Or(b==a+1,z.And(a==k-1,b==k+1)))
prove("discarded rank absent",erase,z.And(a!=k,b!=k,0<=a,b<n))
prove("only the erased branch between exposed neighbors",erase+[a<j,j<b],j==k)
back=lambda a:a-z.If(a>k,1,0)
birth=[0<=k,k<=n,0<=i,i<n]
prove("birth gap provenance",birth+[i!=k,i+1!=k],
      z.And(back(i+1)==back(i)+1,0<=back(i),back(i+1)<n))
prove("insertion predecessor",birth+[i+1==k],back(i)==k-1)
prove("insertion successor",birth+[i==k],back(i+1)==k)

# Interval propagation of a certificate path through a changed batch.
L,H,l,h,x,y,q,cut,next_c=z.Reals("L H l h x y q cut next_c")
inside=lambda a,b,x:z.And(a<x,x<b)
newL,newH=z.If(L>l,L,l),z.If(H<h,H,h)
prove("append common domain",[],inside(newL,newH,x)==z.And(inside(L,H,x),inside(l,h,x)))
prove("deletion can grow the domain",[inside(L,H,q),inside(l,h,q)],
      z.And(L<=newL,newH<=H))
prove("old chain may expire",[L<q,q<h,h<x,x<H,l<q],inside(newL,newH,x),True)
# Every surviving branch contains the comparison probe and the next slab.
# A left-behind probe is allowed to predate multiple no-start columns.
cont=[l<q,q<cut,cut<next_c,next_c<=h]
prior=[L<q,q<cut,cut<next_c,next_c<=H]
prove("survivor path preserves both anchors",cont+prior+[cut<x,x<next_c],
      z.And(inside(newL,newH,q),inside(newL,newH,cut),inside(newL,newH,x)))
prove("newborn shrinks comparison domain",prior+[l==cut,next_c<=h,cut<x,x<next_c],
      z.And(inside(newL,newH,x),z.Not(inside(newL,newH,q))))
prove("membership at unrelated column",[l<x,x<h,L<x,x<H],inside(newL,newH,x))
# For an arbitrary hidden contact, the rightmost left event and leftmost
# right event of its open slab also bracket both incident projections.
outside=lambda a:z.Or(a<=cut,a>=next_c)
point=[cut<x,x<next_c,l<x,x<h,L<x,x<H,outside(l),outside(h),outside(L),outside(H)]
prove("pair present through arbitrary slab",point+[cut<y,y<next_c],inside(newL,newH,y))
# A local check only at one representative coordinate is insufficient.
prove("probe order cannot exclude an interior touch",[q==0,x==1],
      z.Implies((q-1)**2>0,(x-1)**2>0),True)
# Analytic separation of all intervening horizontal branches, including
# the second batch ending at L/4. The lowest possible arc is the secant.
N,D,A=z.Reals("blockers scale ordinate")
zone=[N>=1,D==128*(N+1),x<=D/4,x>=-4*D,A>=0,A*A==25*D*D-(x-D)**2]
prove("arc clears all intervening lines",zone,5*D-1-A>2*N)
prove("crossing line clears all intervening lines",zone,D-x>2*N)
prove("two roots both late",[D>=256,A>=0,A*A==10*D-1],
      z.And(D/4<D-A,D-A<D+A,D+A<6*D))
prove("unrelated event does not imply endpoint",[D>=256],z.And(-4*D<D,D<6*D))

parser = r"""
import {readFileSync} from 'node:fs'
import {registerHooks,stripTypeScriptTypes} from 'node:module'
import {pathToFileURL} from 'node:url'
import {parse,version} from 'acorn'
import assert from 'node:assert/strict'
import {checkSweep} from './packages/kjdraw-sdk/src/geometry/network-sweep.js'
import {position} from './packages/kjdraw-sdk/src/geometry/network-order.js'
import {piece,at} from './packages/kjdraw-sdk/src/geometry/arc-certificate.js'
const js=readFileSync(process.argv[1],'utf8'),ts=readFileSync(process.argv[2],'utf8')
const canonical=s=>JSON.stringify(parse(s,{sourceType:'module',ecmaVersion:'latest'}).body
  .find(n=>n.declaration?.id?.name==='checkSweep').declaration,
  (k,v)=>['start','end','raw'].includes(k)?undefined:typeof v==='bigint'?v.toString():v)
assert.ok(canonical(js)===canonical(stripTypeScriptTypes(ts,{mode:'transform'})))
const file=pathToFileURL(process.argv[1]).href
const replace=(s,a,b)=>{
  assert.equal(s.split(a).length,2,a)
  return s.replace(a,b)
}
const removal='adjacent(left?.b ?? lo, right?.b ?? hi);'
const roots='const roots = branchContact(a.s, b.s);'
const guard='checkGap(a, b);'
let trace=[]
globalThis.observe=(where,a,b,q)=>{
  if(a&&b&&Math.max(a.s.ring,b.s.ring)===1&&a.s.ring!==b.s.ring)
    trace.push({where,q})
}
let instrumented=js
for(const [op,line] of [['birth','adjacent(lo, b);'],['birth','adjacent(b, hi);'],['death',removal]]){
  instrumented=replace(instrumented,line,"globalThis.observe('"+op+"',"+line.slice(9,-2)+",probe);"+line)
}
const empty=replace(js,roots,'const roots = [];')
const variants={instrumented,empty,both:replace(empty,guard,''),skip:replace(js,removal,'')}
const fns={}
for(const [name,source] of Object.entries(variants)){
  const url=file+'?slab-'+name
  const hook=registerHooks({load(u,c,next){
    return u===url?{format:'module',shortCircuit:true,source}:next(u,c)
  }})
  try{fns[name]=(await import(url)).checkSweep}finally{hook.deregister()}
}
function fixture(n,kind,flip,reverse,obscure){
  const L=128*(n+1),pts=[],atoms=[]
  function edge(x,y,X,Y,k=0){
    const a={x:BigInt(x),y:BigInt(y*flip)},b={x:BigInt(X),y:BigInt(Y*flip)}
    const [start,end]=reverse?[b,a]:[a,b]
    const s=piece(start,end,atoms.length,BigInt(k*flip*(reverse?-1:1)),1n)
    atoms.push({a:pts.length,b:pts.length+1,source:s})
    pts.push(at(start),at(end))
  }
  edge(-5*L,0,7*L,0)
  if(kind==='line')edge(-4*L,5*L,6*L,-5*L)
  else{
    const y=5*L+({touch:0,double:-1,clear:1})[kind]
    edge(-4*L,y,6*L,y,1)
  }
  for(let i=1;i<=n;i++){
    edge(-5*L,i,0,i)
    if(obscure)edge(0,n+i,L/4,n+i)
  }
  // No births on these columns. The last old probe must stay valid.
  for(const j of [-3,-2,-1,1])edge(j*L,-10*L,j*L,-9*L)
  return {pts,atoms,L}
}
function outcome(fn,{pts,atoms}){
  try{fn(pts,atoms,position);return 'accepted'}
  catch(e){
    if(e.details?.code!=='validation_failed')throw e
    return e.details.reason
  }
}
const counts={valid:0,delayed:0,backward:0,forward:0,equalProbe:0,skip:0,doubleFault:0,guard:{}}
for(const n of [1,2,7,31,127])for(const flip of [-1,1])for(const reverse of [false,true])
for(const obscure of [false,true])for(const kind of ['line','touch','double','clear']){
  const c=fixture(n,kind,flip,reverse,obscure)
  const baseline=outcome(checkSweep,c)
  trace=[]
  assert.equal(outcome(fns.instrumented,c),baseline)
  const first=trace[0]
  assert.ok(first&&first.where==='death'&&first.q.x< -3n*BigInt(c.L)*first.q.d,'expected cached negative probe')
  const fallback=outcome(fns.empty,c)
  if(kind==='clear'){
    assert.equal(baseline,'accepted')
    assert.equal(fallback,'accepted')
    counts.valid++
  }else{
    assert.equal(baseline,'unsplit interior contact')
    assert.notEqual(fallback,'accepted')
    counts.guard[fallback]=(counts.guard[fallback]??0)+1
    counts.delayed++
    // Tangencies preserve strict order on both sides and cannot be found
    // by testing a final reversed order. Both faults must cause false passes.
    if(kind==='touch'){
      assert.equal(outcome(fns.both,c),'accepted')
      assert.equal(outcome(fns.skip,c),'accepted')
      counts.skip++
      counts.doubleFault++
    }
  }
}
for(const t of [1,4,7]){
  const pt=(x,y)=>({x:BigInt(x),y:BigInt(y)})
  const s=[piece(pt(0,0),pt(8,0),0,0n,1n),piece(pt(0,t),pt(8,t-8),1,0n,1n)]
  const c={pts:s.flatMap(e=>[at(e.a),at(e.b)]),atoms:s.map((source,i)=>({a:2*i,b:2*i+1,source}))}
  trace=[]
  const reason=outcome(fns.instrumented,c)
  assert.equal(reason,outcome(checkSweep,c))
  assert.notEqual(outcome(fns.empty,c),'accepted')
  if(t===4){
    assert.equal(reason,'unresolved contact in open slab')
    counts.equalProbe++
  }else{
    assert.equal(reason,'unsplit interior contact')
    const [{where,q}]=trace
    assert.equal(where,'birth')
    assert.equal(q.x,4n*q.d)
    if(t===1)counts.backward++
    else counts.forward++
  }
}
console.log(JSON.stringify({counts,node:process.version,acorn:version}))
"""
out = subprocess.run([shutil.which("node") or "node","--no-warnings","--input-type=module","-e",
                      parser,*map(str,files[1:3])],cwd=repo,text=True,capture_output=True)
need(out.returncode == 0,out.stderr[:1200])
run = json.loads(out.stdout)
need(initial==hashes(),"changed during measurement")
summary={"z3":z.get_version_string(),"node":run["node"],"acorn":run["acorn"],
         "unsat":len(proofs),"controls":len(controls),"horn":{k:v["counterexample"]
         for k,v in horn_checks.items()},**run["counts"]}
report={"summary":summary,"sha256LF":initial,"proofs":proofs,"controls":controls,
        "horn":horn_checks}
if len(sys.argv)>1:
    need(len(sys.argv)==2,"Pass a fresh JSON path or no argument")
    with Path(sys.argv[1]).open("x",encoding="utf-8") as stream:
        json.dump(report,stream,indent=2)
        stream.write("\n")
print(json.dumps(summary))
