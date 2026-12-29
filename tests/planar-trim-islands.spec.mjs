import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork as compute,computeAuditedAlgebraicNetwork as audit}
  from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const low={angularContacts:'occupied',angularWitness:'compact',maxAngularBits:96}
const fine={...low,maxAngularBits:192}
const strict={...low,angularContacts:'support'}
const t=2**-116
const a={center:[0,0,0],radius:1,startAngle:t,endAngle:1,clockwise:false}
const b=(startAngle,endAngle)=>({center:[1,2*t,0],radius:2*t,startAngle,endAngle,clockwise:false})
const reverse=s=>({...s,startAngle:s.endAngle,endAngle:s.startAngle,clockwise:!s.clockwise})
const l=b(0.25,0.5),r=b(2.25,2.5)

async function check(input,opts,contacts){
  const {network:g}=await audit(input,opts)
  assert.deepEqual(g,await compute(input,opts))
  for(const replay of [checkNetwork,auditNetwork])replay(input,JSON.parse(JSON.stringify(g)),opts)
  const ids=input.map(()=>new Set())
  for(const e of g.edges)for(const u of e.uses)ids[u.source].add(e.from).add(e.to)
  const first=input.findIndex(c=>c.radius===1)
  const shared=[...ids[first]].filter(i=>ids.some((s,j)=>j!==first&&s.has(i)))
  assert.equal(shared.length,contacts)
  return g
}
async function refuses(input,opts){
  for(const run of [compute,audit])await assert.rejects(run(input,opts),e=>e.details?.code==='precision_exhausted')
}

test('two disjoint trims do not fill the gap between them',async()=>{
  await refuses([a,l,r],strict)
  for(const input of [[a,l],[a,r],[a,l,r],[reverse(r),a,reverse(l)]]){
    const g=await check(input,low,0)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[2*input.length,input.length,1])
    assert.equal(g.faces[0].holes.length,input.length)
  }
})

test('a one-ulp gap can contain the nonzero circle intersection',async()=>{
  // In coordinates relative to B, the second intersection lies at
  // pi/2 + 2 atan(2t). Its positive phase offset is below one ulp.
  const m=Math.PI/2
  const left=b(0.25,m),right=b(m+2**-52,2.5)
  for(const input of [[a,left,right],[reverse(right),reverse(left),reverse(a),left,right]]){
    await check(input,low,0)
    const full=[...input,b(m,m+2**-52)]
    await refuses(full,low)
    await check(full,fine,1)
  }
})

test('the farthest active bound survives nested and reversed intervals',async()=>{
  const outer=b(0.1,2.9),inner=b(1.9,2.1)
  for(const input of [[outer,l,r,inner,a],[a,reverse(inner),r,reverse(outer),l,outer]]){
    await refuses(input,low)
    await check(input,fine,1)
  }
})

test('an endpoint on a closed seam remains in the candidate set',async()=>{
  // On B, -pi/2 is the east seam of A. A starts at that exact point.
  const seam={...a,startAngle:0}
  const terminal=b(-2,-Math.PI/2)
  for(const input of [[seam,terminal,l,r],[r,reverse(terminal),reverse(seam),l]]){
    await check(input,low,1)
  }
})
