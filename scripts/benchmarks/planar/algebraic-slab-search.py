"""Connect networkFaces slab searches to a rank invariant. Requires Node 24, Acorn and z3-solver."""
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
modules = [geo / (m + "." + ext) for m in ("algebraic-boundary", "network-order", "arc-certificate")
           for ext in ("js", "ts")]


def hashes():
    return {p.name: hashlib.sha256(p.read_bytes().replace(b"\r\n", b"\n")).hexdigest()
            for p in [here, *modules]}


initial = hashes()
runner = r"""
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import {parse,version} from 'acorn'
import {compare} from './packages/kjdraw-sdk/src/geometry/arc-certificate.js'
import {between as auditBetween,compare as auditCompare} from './packages/kjdraw-sdk/src/geometry/network-order.js'

const src=readFileSync(process.argv[1],'utf8')
const read=source=>parse(source,{sourceType:'module',ecmaVersion:'latest'}).body
const one=([n,...rest])=>{assert.ok(n&&!rest.length);return n}
const canon=n=>JSON.stringify(n,(k,x)=>['start','end','raw'].includes(k)?undefined:
  typeof x==='bigint'?x.toString():x)
const def=(body,id)=>one(body.filter(n=>n.type==='FunctionDeclaration'&&n.id.name===id))
function select(s){
  const all=read(s)
  for(const [from,remote,local] of [['arc-certificate','compare','compare'],['network-order','between','auditBetween'],['network-order','compare','auditCompare']]){
    const imports=all.filter(d=>d.type==='ImportDeclaration'&&d.source.value==='./'+from+'.js')
    one(imports.flatMap(d=>d.specifiers).filter(v=>v.imported?.name===remote&&v.local.name===local))
  }
  const cap=one(all.filter(n=>n.declaration?.declarations?.[0]?.id?.name==='arrangementSpanLimit'))
  assert.equal(cap.declaration.declarations[0].init.value,131072)
  const ceiling=one(all.filter(n=>n.declarations?.[0]?.id?.name==='networkSubdivisionCeiling'))
  assert.equal(ceiling.declarations[0].init.value,1048576)
  return def(all,'networkFaces')
}
const fn=select(src),ts=select(stripTypeScriptTypes(readFileSync(process.argv[2],'utf8'),{mode:'transform'}))
assert.ok(canon(fn)===canon(ts),'networkFaces TS/JS mismatch')
const scan=def(fn.body.body,'scan').body.body
const indexed=def(scan,'indexed').body.body
const locate=def(scan,'locate').body.body
const rank=def(indexed,'rank').body.body
const loop=(body,name)=>one(body.filter(x=>x.type==='ForOfStatement'&&x.left.declarations[0].id.elements?.[1]?.name===name))
const direct=loop(scan,'right').body.body
const ib=loop(indexed,'left').body.body
const left=ib[2].consequent.body
const matches=(actual,fragment)=>assert.equal(canon(actual),canon(read(fragment)),fragment)
const contains=(body,fragment)=>one(body.filter(n=>canon(n)===canon(one(read(fragment)))))
contains(scan,'const xs=points.map(coord)')
contains(scan,'xs.sort(compare)')
contains(scan,"for(let i=1;i<xs.length;i++) if(auditCompare(xs[i-1],xs[i])>0) reject('unordered section events','validation_failed')")
contains(left,"if(!lo||auditCompare(xs[lo-1],left))reject('nonadjacent left slab','validation_failed')")
contains(direct,"if(lo===xs.length||auditCompare(xs[lo],right))reject('nonadjacent right slab','validation_failed')")
contains(scan,'const coord=turn?Y:X')
const wrapped=s=>read('function f(){for(;;){'+s+'}}')[0].body.body[0].body.body
assert.equal(canon(ib.slice(0,2)),canon(wrapped('if(!pending.has(root))continue;let q=queries.at(-1)?.q;')))
assert.equal(canon(ib[2].test),canon(read('!last||auditCompare(last,left)')[0].expression))
const runs=one(scan.filter(s=>s.type==='ForStatement'&&s.init?.declarations?.[0]?.id.name==='begin'))
const extreme=one(runs.body.body.filter(n=>n.type==='IfStatement'&&n.test.name==='c'))
assert.equal(canon(extreme.consequent.right),canon(read('[-1n,1n]')[0].expression))
assert.equal(canon(extreme.consequent.body.body.slice(0,3)),
  canon(wrapped('const p={x:c.x,y:c.y,u:k,v:0n,r:c.rr,w:c.w};xs.push(X(p));if(!covers(curve,p))continue;')))
assert.equal(extreme.consequent.left.declarations[0].id.name,'k')
for(const [body,edge] of [[scan,'right'],[indexed,'left']]){
  const source=loop(body,edge).right
  assert.equal(canon(source),canon(read('[...'+edge+'most].sort((a,b)=>compare(a[1],b[1]))')[0].expression))
}
contains(left,"if(lo===xs.length)reject('missing left slab','validation_failed')")
contains(left,'q=auditBetween(left,xs[lo])')
contains(left,'last=left')
contains(direct,"if(!lo)reject('missing network slab','validation_failed')")
contains(direct,'const x=xs[lo-1]')
contains(direct,'const q=auditBetween(x,right)')
for(const body of [direct,left])contains(body,"if(!q)reject('network section isolation budget','precision_exhausted')")
assert.equal(canon(rank.at(-1)),canon(wrapped('return lo')[0]))
assert.equal(canon(locate.at(-1)),canon(wrapped('return lo<end&&compare(parameter(source,points[atoms[lo].a]),t)<0?lo:-1')[0]))
const specs={
  direct:[direct,'0','xs.length','m','','xs[m],right'],
  indexed:[left,'0','xs.length','mid','','xs[mid],left'],
  rank:[rank,'0','queries.length','mid',',q=queries[mid].q','{a:q.x,b:0n,r:0n,w:q.d},x'],
  locate:[locate,'begin','end','mid','','parameter(source,points[atoms[mid].b]),t']
}
const programs={},ir={}
for(const [name,[body,begin,end,mid,extra,args]] of Object.entries(specs)){
  const loop=one(body.filter(n=>n.type==='WhileStatement'&&n.test.left.name==='lo'))
  const init=body[body.indexOf(loop)-1]
  const [decl,update]=loop.body.body
  const test=update.test.operator,inc=update.consequent.expression.right.right.value
  const shift=decl.declarations[0].init.right.value
  assert.ok(['<','<='].includes(test)&&Number.isInteger(inc)&&Number.isInteger(shift))
  // Every AST node is matched. Only these three parameters reach the solver.
  matches([init,loop],'let lo='+begin+',hi='+end+';while(lo<hi){const '+mid+
    '=(lo+hi)>>>'+shift+extra+';if(compare('+args+')'+test+'0)lo='+mid+'+'+inc+';else hi='+mid+';}')
  ir[name]={test,inc,shift}
  programs[name]=new Function('compare','xs','left','right','queries','x','parameter','source',
    'points','atoms','begin','end','t',src.slice(init.start,loop.end)+';return lo')
}
const rightIndex=(xs,r)=>programs.direct(compare,xs,null,r)
const leftIndex=(xs,l)=>programs.indexed(compare,xs,l)
const rankOf=(queries,x)=>programs.rank(compare,null,null,null,queries,x)
function guard(body,indexed){
  const start=body.findIndex(n=>n.type==='WhileStatement'&&n.test.left.name==='lo')+1
  const stop=contains(body,"if(!q)reject('network section isolation budget','precision_exhausted')")
  assert.ok(start>0&&body.indexOf(stop)>start)
  const code=src.slice(body[start].start,stop.end)
  return new Function('xs','left','right','lo','auditCompare','auditBetween','reject',
    (indexed?'let q;':'')+code+';return q')
}
const rightGuard=guard(direct,false),leftGuard=guard(left,true)
function verify(which,xs,x,index,answer){
  const run=lo=>which(xs,x,x,lo,auditCompare,auditBetween,(reason,code)=>{throw new Error(code)})
  assert.deepEqual(run(index),answer)
  for(const bad of [index-1,index+1]){
    assert.throws(()=>run(bad),/^(Error: )?(validation_failed|precision_exhausted)$/)
    counts.rejected++
  }
}
const counts={rejected:0,equalRanks:0,families:0,direct:0,indexed:0,ranks:0,locate:0,probes:0,equalAdjacencies:0}
const rational=a=>({a,b:0n,r:0n,w:1n})
function family(bits,offset){
  // Strictly known order. Distinct encodings in each equality class.
  const k=1n<<BigInt(bits),c=k*BigInt(offset),kk=k*k
  const groups=[[-1n,kk+1n],[-1n,kk],[-1n,kk-1n],[-1n,1n],[0n,0n],
                [1n,1n],[1n,kk-1n],[1n,kk],[1n,kk+1n]]
  const xs=[],groupInfo=new Map()
  for(const [i,[s,r]] of groups.entries()){
    const f=BigInt(i+3)
    const data=[{a:c,b:s,r,w:1n},{a:f*c,b:s,r:f*f*r,w:f},
                {a:c*f,b:s*f,r,w:f}]
    if(r===kk||r<=1n)data.push(rational(c+s*(r===kk?k:r)))
    for(const v of data){xs.push(v);groupInfo.set(v,i)}
  }
  xs.reverse().sort(compare)
  const indices=xs.map(v=>groupInfo.get(v))
  assert.deepEqual(indices,indices.slice().sort((a,b)=>a-b))
  const queries=[]
  for(const [i,event] of xs.entries()){
    const id=indices[i],a=rightIndex(xs,event),b=leftIndex(xs,event)
    assert.equal(a,indices.indexOf(id))
    assert.equal(b,indices.lastIndexOf(id)+1)
    counts.direct++;counts.indexed++
    if(i&&indices[i-1]===id)counts.equalAdjacencies++
    if(a)verify(rightGuard,xs,event,a,probe(xs[a-1],event,id-1))
    if(b<xs.length){
      const q=probe(event,xs[b],id)
      verify(leftGuard,xs,event,b,q)
      const previous=queries.at(-1)
      queries.push({q:previous?.id===id?previous.q:q,id})
    }
  }
  function probe(l,h,index){
    const q=auditBetween(l,h)
    assert.ok(q&&q.d>0n)
    const z=q.x-q.d*c,sg=BigInt(z>0n)-BigInt(z<0n)
    const side=([s,r])=>sg!==s?sg-s:s*(z*z-r*q.d*q.d)
    assert.ok(side(groups[index])>0n&&side(groups[index+1])<0n)
    counts.probes++
    return q
  }
  // Repeat identical query objects as in shared left slabs.
  const twice=queries.flatMap(row=>[row,row])
  for(const [i,x] of xs.entries()){
    assert.equal(rankOf(twice,x),twice.filter(v=>v.id<indices[i]).length)
    counts.ranks++
  }
  for(const {q,id} of queries){
    const x={a:q.x,b:0n,r:0n,w:q.d}
    assert.equal(rankOf(twice,x),twice.filter(v=>v.id<id).length)
    counts.equalRanks++
  }
  // A nonzero start index, a gap and a shared endpoint.
  const spans=[[0,2],[2,4],[6,8]]
  const atoms=[null,...spans.map(([a,b])=>({a:indices.indexOf(a),b:indices.indexOf(b)}))]
  for(const [i,t] of xs.entries()){
    const j=programs.locate(compare,null,null,null,null,null,(_,v)=>v,null,xs,atoms,1,4,t)
    assert.equal(j,1+spans.filter(([,b])=>b<=indices[i]).length)
    counts.locate++
  }
  counts.families++
}
for(const bits of [8,96,384,1074,4096])for(const offset of [-3,0,7])family(bits,offset)
const dense=Array(524288).fill(rational(0n))
dense[0]=rational(-1n)
dense[dense.length-1]=rational(1n)
assert.equal(rightIndex(dense,rational(0n)),1)
assert.equal(leftIndex(dense,rational(0n)),dense.length-1)
const expanded=Array(4*1048576).fill(rational(0n))
expanded[0]=rational(-1n)
expanded[expanded.length-1]=rational(1n)
assert.equal(rightIndex(expanded,rational(0n)),1)
assert.equal(leftIndex(expanded,rational(0n)),expanded.length-1)
console.log(JSON.stringify({acorn:version,node:process.version,ir,counts,dense:dense.length,expanded:expanded.length}))
"""
output = subprocess.run([shutil.which("node") or "node", "--no-warnings", "--input-type=module", "-e",
                         runner, *map(str, modules[:2])], cwd=repo, text=True, capture_output=True)
need(output.returncode == 0, output.stderr[:1100])
execution = json.loads(output.stdout)
proofs = []
controls = []


def prove(name, premise, claim, control=False):
    solver = z.Solver()
    solver.set(timeout=5000)
    solver.add(*premise)
    need(solver.check() == z.sat, (name, "bad premise"))
    solver.add(z.Not(claim))
    result = solver.check()
    need(result == (z.sat if control else z.unsat), (name, result, solver.reason_unknown()))
    row = {"name": name, "counterexample": str(result)}
    if control:
        row["model"] = str(solver.model())
    (controls if control else proofs).append(row)


cap = 131072
maximum = 4*cap
L, H = z.BitVecs("lo32 hi32", 32)
prove("unsigned midpoint", [z.ULE(L, H), z.ULE(H, maximum)],
      z.LShR(L+H, 1) == L+z.LShR(H-L, 1))
lo, hi, k, end, begin, cmp = z.Ints("lo hi k end begin cmp")
inv = [0 <= begin, begin <= lo, lo <= k, k <= hi, hi <= end, end <= maximum]
prove("indices fit", inv, z.And(lo+hi < 2**32, lo+hi < 2**53))
prove("exit", inv+[z.Not(lo < hi)], z.And(lo == k, hi == k))


def transition(name, ir, control=False, bounds=inv, label=""):
    shift = ir["shift"] % 32
    mid = (lo+hi)/(2**shift)
    # k is the first index outside the desired prefix, including a
    # prefix that fills the whole input. Use the target strictness here.
    prefix = cmp < 0 if name in ("direct", "rank") else cmp <= 0
    step = cmp < 0 if ir["test"] == "<" else cmp <= 0
    out_lo, out_hi = z.If(step, mid+ir["inc"], lo), z.If(step, hi, mid)
    premise = bounds+[lo < hi, cmp >= -1, cmp <= 1, (mid < k) == prefix]
    if not control:
        prove(label+name+" read", bounds+[lo < hi], z.And(lo <= mid, mid < hi))
    safe = z.And(lo <= out_lo, out_lo <= k, k <= out_hi, out_hi <= hi,
                 out_hi-out_lo < hi-lo)
    prove(label+name+" iteration "+str(ir), premise, safe, control)


for name, ir in execution["ir"].items():
    transition(name, ir)
    transition(name, dict(ir, test="<=" if ir["test"] == "<" else "<"), True)
transition("direct", dict(execution["ir"]["direct"], inc=0), True)
transition("indexed", dict(execution["ir"]["indexed"], inc=2), True)

# Preserve the default suite above and repeat the actual transition
# obligations for every admitted output limit. Lengths count event
# entries, not input curves. Bit-vector addition is unsigned here.
limit, cuts, atoms = z.Ints("limit cuts atoms")
accepted = [1 <= limit, limit <= 1048576]
prove("event length ceiling", accepted+[0 <= atoms, atoms <= limit, cuts >= 0, cuts <= 2*limit],
      cuts+2*atoms <= 4*1048576)
prove("expanded unsigned midpoint", [z.ULE(L, H), z.ULE(H, 4*1048576)],
      z.LShR(L+H, 1) == L+z.LShR(H-L, 1))
wide = accepted+[0 <= begin, begin <= lo, lo <= k, k <= hi, hi <= end, end <= 4*limit]
prove("configured indices fit", wide, z.And(lo+hi <= 2**23, lo+hi < 2**32, lo+hi < 2**53))
prove("configured exit", wide+[z.Not(lo < hi)], z.And(lo == k, hi == k))
prove("default bound inadequate", wide+[lo < hi], hi <= maximum, True)
for name, ir in execution["ir"].items():
    transition(name, ir, bounds=wide, label="configured ")

# Adjacent event gaps. Neither bound may split an equality class.
left, right, l, h, q, x, y = z.Reals("left right l h q x y")
gap = [l < q, q < h]
event = lambda value: z.Or(value <= l, value >= h)
prove("no event at probe", gap+[event(x)], x != q)
prove("right interval contains query", gap+[left < h, event(left)], left < q)
prove("left interval contains query", gap+[l < right, event(right)], q < right)
prove("active iff open containment", gap+[event(x), event(y), x < y],
      z.And(x <= l, l < y) == z.And(x < q, q < y))
prove("increasing queries", gap+[event(x), x > l, y > x], q < y)
prove("nondecreasing direct starts", gap+[event(y), y >= h, y > x, event(x),
      z.Or(h <= x, h >= y), z.Or(l <= x, l >= y)], l <= x)
# A proposed cut lo has previous value l and current value h.
# j outside this adjacent pair is constrained by monotonicity.
j, cut = z.Ints("j cut")
ordered = [j >= 0, cut >= 1, z.If(j < cut, x <= l, x >= h)]
prove("right guard implies correct cut", ordered+[right == h, l < q, q < right],
      (j < cut) == (x < right))
prove("left guard implies correct cut", ordered+[left == l, left < q, q < h],
      (j < cut) == (x <= left))
prove("strict probe alone misses a column", ordered+[l < q, q < right, j == cut,
      x == h, q < h], (j < cut) == (x < right), True)
prove("strict probe alone skips a successor", ordered+[left < q, q < h, j == cut-1,
      x == l, left < l, l < q], (j < cut) == (x <= left), True)
prove("accidental endpoint probe", [l == q, q < h, x == l, y == h],
      z.And(x <= l, l < y) == z.And(x < q, q < y), True)

need(initial == hashes(), "sources changed during measurement")
summary = {"node": execution["node"], "acorn": execution["acorn"], "z3": z.get_version_string(),
           "unsat": len(proofs), "controls": len(controls), "dense": execution["dense"],
           "expanded": execution["expanded"], "replay": execution["counts"]}
report = {"summary": summary, "sha256LF": initial, "loops": execution["ir"],
          "proofs": proofs, "controls": controls}
if len(sys.argv) > 1:
    need(len(sys.argv) == 2, "Pass a fresh path or no argument")
    with Path(sys.argv[1]).open("x", encoding="utf-8") as stream:
        json.dump(report, stream, indent=2)
        stream.write("\n")
print(json.dumps(summary))
