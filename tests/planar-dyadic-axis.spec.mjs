import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork as plain,computeAuditedAlgebraicNetwork as checked} from '../packages/kjdraw-sdk/src/index.js'
import {referenceNetwork} from '../scripts/benchmarks/planar/algebraic-reference-network.mjs'
import {matchNetworks} from '../scripts/benchmarks/planar/algebraic-reference-match.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const arc=(a,b,clockwise=false)=>({center:[0,0,0],radius:1,clockwise,startAngle:a,endAngle:b})
const line=(x,y,u,v)=>({start:[x,y,0],end:[u,v,0],bulge:0})
const caps=[96,192,384,768]
const limited=e=>e.details?.status==='refused' && e.details?.code==='precision_exhausted'
const raw=input=>input.map(s=>'center' in s?s:[s.start[0],s.start[1],s.bulge,s.end[0],s.end[1]])

test('last dyadic cell preserves the interior midpoint, direction and tangent seam',async()=>{
  const tangent=line(1,-1,1,1)
  for(const bits of caps) for(const t of [2**(-bits-3),Number.MIN_VALUE]) {
    const input=[arc(-t,0),tangent,arc(0,-t,true)]
    const opts={maxAngularBits:bits}
    const {network:g}=await checked(input,opts)
    const {network:reference}=referenceNetwork(input,{minimum:bits})
    assert.deepEqual(g,await plain(input,opts))
    assert.equal(matchNetworks(reference,g).moved,0)
    auditNetwork(raw(input),g)
    const [a,b]=g.angleBounds
    assert.equal(a.start,b.end)
    assert.equal(a.end,b.start)
    assert.equal(a.bits,bits)
    assert.equal(b.bits,bits)
    const p=g.points[a.start],d=1n<<BigInt(bits)
    const x=BigInt(p.x),y=BigInt(p.y),w=BigInt(p.w)
    assert.equal(g.exponent,0)
    assert.equal(w,d*d+(d-1n)**2n)
    assert.equal(x*d,(d-1n)*(w-y))
    assert.ok(x>0n && y<0n)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[4,3,1])
  }
})

test('a dyadic axis point cannot be moved to a non-dyadic rank',async()=>{
  for(const bits of caps) {
    const t=2**(-bits-5)
    const sameCell=[arc(-2*t,-t)]
    const independent=[arc(-t,0),arc(-2*t,-.25,true)]
    for(const run of [plain,checked]) {
      for(const input of [sameCell,independent,[arc(0,t)]])
        await assert.rejects(run(input,{maxAngularBits:bits}),limited)
    }
    const {network:g}=await checked(sameCell,{angularWitness:'compact',maxAngularBits:bits})
    assert.notEqual(g.angleBounds[0].start,g.angleBounds[0].end)
  }
})

test('a stationary contact between the dyadic proxy and the terminal still refuses',async()=>{
  for(const bits of caps) {
    const d=2**-bits,t=d/16
    const safe=[arc(-t,0),line(0,-d/32,2,-d/32)]
    const cross=[arc(-t,0),line(0,-d/4,2,-d/4)]
    for(const angularContacts of ['support','occupied']) {
      const opts={maxAngularBits:bits,angularContacts}
      const {network:g}=await checked(safe,opts)
      assert.deepEqual(g,await plain(safe,opts))
      assert.equal(g.points.length,5)
      assert.equal(matchNetworks(referenceNetwork(safe,{minimum:bits}).network,g).moved,0)
      auditNetwork(raw(safe),g,{angularContacts})
      for(const run of [plain,checked]) await assert.rejects(run(cross,opts),limited)
      const full=await checked(cross)
      assert.equal(full.network.points.length,4)
      matchNetworks(referenceNetwork(cross).network,full.network)
    }
  }
})

test('a width-two boundary cell can move toward the pole without losing cuts',async()=>{
  for(const [bits,degrees] of [[384,true],[768,true],[768,false]]) {
    const d=2**-bits
    const angle=-d*(180/Math.PI)
    const tip={...arc(-d,0),center:[-1,0,0],
      ...(degrees?{startAngleDegrees:angle,startAngle:angle*Math.PI/180}:{})}
    // The inclined line cuts the true arc once if its endpoint residual
    // d*(y+d)-(k-d)*x is negative. At k=2^-57 only the proxy misses it.
    for(const k of [d,2**-57,2**-49]) {
      const input=[tip,line(0,-d,-d,-k)]
      const count=g=>g.edges.filter(e=>e.uses.some(u=>u.source===0)).length
      const full=(await checked(input)).network
      assert.equal(count(full),k===2**-49?1:2)
      matchNetworks(referenceNetwork(input).network,full)
      for(const angularContacts of ['support','occupied']) {
        const opts={maxAngularBits:bits,angularContacts}
        if(k===2**-57) {
          for(const run of [plain,checked]) await assert.rejects(run(input,opts),limited)
          continue
        }
        const {network:g}=await checked(input,opts)
        assert.deepEqual(g,await plain(input,opts))
        assert.equal(count(g),count(full))
        assert.equal(g.angleBounds[0].bits,bits)
        matchNetworks(full,g)
      }
    }
  }
})
