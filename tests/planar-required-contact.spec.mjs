import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicNetwork as plain, computeAuditedAlgebraicNetwork as audited } from '../packages/kjdraw-sdk/src/index.js'
import { checkNetwork } from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import { auditNetwork } from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

// The right-hand support root is near y=2^-101. The upper sweep A
// covers it before rounding. The 96-bit innermost positive parameter
// moves A's first tip past the root. B stops just short of the root,
// but its initial proxy overshoots it. Only B can clear this conflict.
const alpha=2**-110, beta=2**-94
const A={center:[4.135638112138331e-74,0,0],radius:1,startAngle:alpha,endAngle:0.2,clockwise:false}
const B={center:[1.2743957412149887e-57,beta+2**-101,0],radius:1,
  startAngle:-beta/2,endAngle:-beta,clockwise:true}
const prefix={...A,startAngle:0,endAngle:alpha}
const policy=(maxAngularBits,maxContactBranches=1)=>({
  angularWitness:'compact',angularContacts:'occupied',maxAngularBits,maxContactBranches,
})

async function verified(input,options,[points,edges,components]){
  const {network:g,audit,embedding}=await audited(input,options)
  assert.deepEqual(await plain(input,options),g)
  assert.deepEqual(g.sources,input)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components],
    [points,edges,1,components])
  const wire=JSON.parse(JSON.stringify(g))
  assert.equal(checkNetwork(input,wire,options).components,components)
  assert.equal(auditNetwork(input,wire,options).uses,audit.uses)
  return g
}

// Exact sign of the power of a returned rational endpoint with respect
// to the opposite unit support. This distinguishes the two adjacent
// placements even when their coordinates round to the same Number.
function side(g,source,tip,other){
  const index=g.sources.findIndex(s=>s.radius===source.radius && s.center[1]===source.center[1] &&
    s.startAngle===source.startAngle && s.endAngle===source.endAngle)
  const bound=g.angleBounds.find(b=>b.source===index)
  const p=g.points[bound[tip]]
  assert.equal(BigInt(p.u),0n)
  assert.equal(BigInt(p.v),0n)
  const unit=2**-g.exponent,w=BigInt(p.w)
  const x=BigInt(p.x)-BigInt(other.center[0]*unit)*w
  const y=BigInt(p.y)-BigInt(other.center[1]*unit)*w
  const power=x*x+y*y-(BigInt(unit*other.radius)*w)**2n
  assert.notEqual(power,0n)
  return power>0n ? 1 : -1
}

for(const reverse of [false,true]){
  const order=rows=>reverse?[...rows].reverse():rows
  const label=reverse?'reversed':'forward'
  test('mandatory occupied support constrains the other arc, '+label,async()=>{
    for(const bits of [96,192]){
      for(const [input,counts] of [
        [[A,B],[4,2,2]],
        [[prefix,A,B],[5,3,2]],
        [[{...prefix,endAngle:2*alpha},A,B],[6,4,2]],
      ]){
        const g=await verified(order(input),policy(bits),counts)
        assert.equal(side(g,B,'end',A),1)
        assert.equal(side(g,A,'start',B),bits===96?-1:1)
        assert.equal(g.edges.filter(e=>e.uses.length===2).length,Number(counts[0]===6))
      }
    }
  })

  test('both occupied sides require separation, '+label,async()=>{
    // Extending B past the root makes A's 96-bit motion unavoidable.
    const across={...B,startAngle:-beta,endAngle:-2*beta}
    const input=order([A,across])
    for(const run of [plain,audited])for(const budget of [1,'all']){
      await assert.rejects(run(input,policy(96,budget)),e=>
        e.details?.code==='precision_exhausted' && e.details.status==='refused' &&
        e.details.contactSearch===undefined)
    }
    const g=await verified(input,policy(192),[5,4,1])
    assert.equal(side(g,across,'start',A),1)
    assert.equal(side(g,across,'end',A),-1)
    const degrees=g.points.map(()=>0)
    for(const edge of g.edges){degrees[edge.from]++;degrees[edge.to]++}
    assert.deepEqual(degrees.sort(),[1,1,1,1,4])
  })

  test('an open gap and a forced contact coexist across retry passes, '+label,async()=>{
    // The small copy leaves the root in a real gap. Its overlapping
    // endpoint hulls alone cannot justify a mandatory contact.
    const small=[prefix,{...A,startAngle:2**-100},B].map(s=>({
      ...s,radius:0.5,center:s.center.map(x=>x/2),
    }))
    const input=order([A,B,...small])
    for(const bits of [96,192]){
      const g=await verified(input,policy(bits,'all'),[10,5,5])
      assert.equal(side(g,B,'end',A),1)
    }
  })
}