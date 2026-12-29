import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as module from 'node:module'
import test from 'node:test'
import { computeAlgebraicNetwork as plain, computeAuditedAlgebraicNetwork as audited } from '../packages/kjdraw-sdk/src/index.js'
import { checkNetwork } from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import { auditNetwork } from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const policy=(angularWitness,maxAngularBits)=>({
  angularContacts:'occupied',angularWitness,maxAngularBits,maxContactBranches:1,
})
const arc=(y,radius,startAngle,endAngle)=>({
  center:[0,y,0],radius,startAngle,endAngle,clockwise:startAngle>endAngle,
})

// Before uniform scaling by d, the first two circles have radius 1
// and centers (0,0) and (0,2d). The third has radius and ordinate
// 1/(2d). Thus all three contain (±sqrt(1-d²),d). Only the third
// trim covers the right root. Both tiny tips would sweep past it at
// the first interior order-2^96 site.
const d=2**-116,t=2**-120
const A=arc(0,d,t,2*t),B=arc(2*d*d,d,-t,-2*t)
const C=arc(.5,.5,-Math.PI/2,0)
const triples=[[A,B,C],[B,A,C],[A,C,B],[B,C,A],[C,A,B],[C,B,A]]

// A separate pencil with exactly representable binary64 coordinates.
// (R+y-e)(R-y+e)=1-e² implies the common roots (±sqrt(1-e²),e).
// At the two small tips e < e*pi/Math.PI < e + 2^-100. The dyadic
// 96-bit comparison straddles the root. 192 bits separate the tips.
const e=2**-48,Q=1n<<48n
function pencil(){
  const factors=[3n,3n,5n,7n,13n,17n,97n,193n,241n,257n,673n,65537n,22253377n]
  const divisors=new Set([1n])
  for(const p of factors){
    for(const u of [...divisors])divisors.add(u*p)
  }
  const rows=[arc(0,1,e,2*e),arc(2*e,1,-e,-2*e)]
  for(const u of divisors){
    if(u<=Q+1n || u>=1n<<52n)continue
    const v=(Q*Q-1n)/u
    assert.equal(u*v,Q*Q-1n)
    rows.push(arc(Number(2n+u-v)*e/2,Number(u+v)*e/2,-Math.PI/2,0))
    if(rows.length===32)break
  }
  assert.equal(new Set(rows.map(r=>r.center[1])).size,32)
  return rows
}
const bundle=pencil()
const orders=[bundle,[bundle[1],bundle[0],...bundle.slice(2)],bundle.slice().reverse()]

async function refused(input,witness){
  for(const run of [plain,audited]){
    await assert.rejects(run(input,policy(witness,96)),err=>
      err.details?.status==='refused' && err.details.code==='precision_exhausted' &&
      err.details.contactSearch===undefined && err.details.pendingDepth===undefined)
  }
}

async function verify(input,opts){
  const {network:g,audit,embedding}=await audited(input,opts)
  assert.deepEqual(await plain(input,opts),g)
  assert.deepEqual(g.sources,input)
  const graph=JSON.parse(JSON.stringify(g))
  assert.equal(checkNetwork(input,graph,opts).components,3)
  assert.equal(auditNetwork(input,graph,opts).uses,audit.uses)
  const big=input.length===32
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components],
    big?[65,62,1,3]:[6,3,1,3])
  const degrees=g.points.map(()=>0)
  const paths=input.map(()=>[])
  for(const edge of g.edges){
    degrees[edge.from]++
    degrees[edge.to]++
    assert.equal(edge.uses.length,1)
    const {source,reverse}=edge.uses[0]
    paths[source].push(reverse?[edge.to,edge.from]:[edge.from,edge.to])
  }
  assert.deepEqual(degrees.filter(n=>n!==1),big?[60]:[])
  const root=degrees.indexOf(60)
  assert.equal(g.angleBounds.length,input.length)
  for(const {source,start,end} of g.angleBounds){
    const edges=paths[source]
    if(big && input[source].radius!==1){
      assert.equal(edges.length,2)
      assert.ok(edges.some(([u,v])=>u===start && v===root))
      assert.ok(edges.some(([u,v])=>u===root && v===end))
    }else assert.deepEqual(edges,[[start,end]])
  }
  if(big){
    const p=g.points[root],unit=1n<<BigInt(-g.exponent)
    const w=BigInt(p.w)*unit,u=BigInt(p.u),r=BigInt(p.r)
    assert.equal(BigInt(p.x),0n)
    assert.ok(u>0n && r>0n)
    assert.equal(Q*Q*u*u*r,(Q*Q-1n)*w*w)
    assert.equal(BigInt(p.v),0n)
    assert.equal(Q*BigInt(p.y),w)
  }
}

test('a third occupied trim forces rejection without spending a search leaf',async()=>{
  for(const input of triples){
    await refused(input,'compact')
    await verify(input,policy('compact',192))
  }
})

test('a common support alone cannot force a contact on the opposite half',async()=>{
  const input=[A,B,arc(.5,.5,0,Math.PI/2)]
  for(const run of [plain,audited]){
    await assert.rejects(run(input,policy('compact',96)),err=>
      err.details?.contactSearch==='truncated' && err.details.branchesTried===1)
  }
  await verify(input,policy('compact',192))
})

test('32 coaxial arcs retain one degree-60 crossing in either witness mode',async()=>{
  for(const input of orders){
    await refused(input,'dyadic')
    await verify(input,policy('dyadic',192))
    await verify(input,policy('compact',96))
  }
})

// A public dyadic refusal cannot distinguish a coupled first request
// from a forced one. Observe the unmodified selector in an isolated
// module instance on Node versions exposing synchronous loader hooks.
test('both the tree and pencil force their first ambiguous request',
  {skip:!module.registerHooks},async()=>{
    const url=new URL('../packages/kjdraw-sdk/src/geometry/algebraic-boundary.js',import.meta.url)
    const source=readFileSync(url,'utf8')+
      '\nexport {sources,angularFamily,checkTrimSupports,CoupledRefinement,RefineAngle,circlePencil}\n'
    url.search='?junction-test'
    const hook=module.registerHooks({load(id,ctx,next){
      if(id===url.href)return {format:'module',shortCircuit:true,source}
      return next(id,ctx)
    }})
    let impl
    try{impl=await import(url)}finally{hook.deregister()}
    for(const input of [...triples,...orders]){
      const compact=input.length===3
      const {inputs}=impl.sources(input,false,true)
      const rows=inputs.slice()
      const requested=Object.assign(new Map(),{limit:96,compact,occupied:true})
      for(const i of input.keys())impl.angularFamily([i],input,inputs,rows,requested)
      const edges=rows.flat()
      assert.equal(impl.circlePencil(edges,true)?.groups.size,compact?undefined:32)
      assert.throws(()=>impl.checkTrimSupports(edges),err=>
        err instanceof impl.RefineAngle && !(err instanceof impl.CoupledRefinement) &&
        input[err.group].radius===(compact?d:1))
    }
  })