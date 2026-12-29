import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicNetwork as plain, computeAuditedAlgebraicNetwork as audited } from '../packages/kjdraw-sdk/src/index.js'
import { checkNetwork } from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import { auditNetwork } from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

// Every supporting circle has power d² at the origin. The upper and
// lower centers lie on different horizontal rays. Sorting by direction
// reverses the visits to B and C relative to the original spatial tree.
const d=2**-120,t=2**-130
const arc=(r,y,a,b)=>({center:[-r,y,0],radius:r,startAngle:a,endAngle:b,clockwise:b<a})
const policy=(maxAngularBits,maxContactBranches=1)=>({
  angularWitness:'compact',angularContacts:'occupied',maxAngularBits,maxContactBranches,
})
function scene(n,swap,triangle=false){
  const a=arc(1,-d,t,triangle ? .5 : 2*t)
  const b=arc(swap?3:2,d,-t,-2*t)
  const c=arc(swap?2:3,d,-Math.PI/2,0)
  const input=[a,b,c]
  if(triangle)input.push(arc(3.5,d,-Math.PI/2,0))
  // Only the first few trims reach the vicinity of the common poles.
  for(let i=0;input.length<n;i++)input.push(arc(1.125+i/64,i%2?d:-d,Math.PI/2,Math.PI))
  return input
}

async function refuse(input,truncated,budget=1){
  for(const run of [plain,audited]){
    await assert.rejects(run(input,policy(96,budget)),err=>{
      const info=err.details
      assert.equal(info.status,'refused')
      assert.equal(info.code,'precision_exhausted')
      assert.equal(info.reason,truncated?'unvisited angular contact branches':'angular endpoint isolation budget')
      assert.equal(info.contactSearch,truncated?'truncated':undefined)
      assert.equal(info.branchesTried,truncated?1:undefined)
      assert.equal(info.pendingDepth,truncated?1:undefined)
      return true
    })
  }
}

async function recover(input,expected){
  const options=policy(192)
  const {network:g,audit,embedding}=await audited(input,options)
  assert.deepEqual(g,await plain(input,options))
  assert.deepEqual(g.sources,input)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components],expected)
  const graph=JSON.parse(JSON.stringify(g))
  assert.equal(checkNetwork(input,graph,options).components,embedding.components)
  assert.equal(auditNetwork(input,graph,options).uses,audit.uses)
  const paths=input.map(()=>[])
  for(const edge of g.edges){
    assert.equal(edge.uses.length,1)
    const u=edge.uses[0]
    paths[u.source].push(u.reverse?[edge.to,edge.from]:[edge.from,edge.to])
  }
  const routes=[]
  assert.equal(g.angleBounds.length,input.length)
  for(const {source,start,end} of g.angleBounds){
    const path=[start]
    for(const _ of paths[source]){
      const next=paths[source].filter(([i])=>i===path.at(-1))
      assert.equal(next.length,1)
      path.push(next[0][1])
    }
    assert.equal(path.at(-1),end)
    routes[source]=path
  }
  return {g,routes}
}

for(const swap of [false,true]){
  test('equal-power replay preserves '+(swap?'a pending alternative':'a forced first request'),async()=>{
    // With radius 3 on C the original tree visits the fixed trim
    // first. With radius 3 on B it first encounters two uncertain
    // tips. At 96 bits only the second order has a pending choice.
    for(const n of [31,32,48]){
      const input=scene(n,swap)
      await refuse(input,swap)
      if(swap)await refuse(input,false,'all')
      const {routes}=await recover(input,[2*n,n,1,n])
      assert.ok(routes.every(path=>path.length===2))
    }
  })
}

test('a shared pole and two nearby secondary crossings enclose a separate face',async()=>{
  const input=scene(32,false,true)
  await refuse(input,false)
  const {g,routes}=await recover(input,[65,36,2,30])
  const [a,b,c,f]=routes
  assert.deepEqual([a.length,b.length,c.length,f.length],[4,2,3,3])
  // The larger disk contains the smaller one. Starting outside both,
  // A enters the larger disk first, then crosses the smaller circle.
  assert.equal(a[1],f[1])
  assert.equal(a[2],c[1])
  assert.equal(c[2],f[2])
  const corners=new Set([a[1],a[2],c[2]])
  assert.equal(corners.size,3)
  const shell=g.walks[g.faces[1].shell]
  assert.equal(shell.length,3)
  assert.deepEqual(new Set(shell.map(h=>h&1?g.edges[h>>1].to:g.edges[h>>1].from)),corners)
  assert.deepEqual(g.faces[1].holes,[])
})