import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork,computeAuditedAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

// Different exact phases round to the same binary64 angle. Both true
// tips precede the only two available witnesses between the segment roots.
const R=2**28,r=5334481812020185*2**-147,deg=4775676464344631*2**-141
const base={center:[-R,0,0],radius:R,startAngle:r,endAngle:r}
const arc={...base,endAngleDegrees:deg,clockwise:false}
const back={...base,startAngleDegrees:deg,clockwise:true}
const line=A=>({start:[-A/2**90,R*r,0],end:[1e15/2**35,2*R*r,0],bulge:0})
const left=line(1404464416988700),right=line(1404464416989900)
const low={angularWitness:'compact',maxAngularBits:96}
for(const angularContacts of ['support','occupied']){
  const opts={...low,angularContacts}
  test('two synchronous tips keep distinct placements and directed uses under '+angularContacts,async()=>{
    assert.equal(deg*Math.PI/180,r)
    for(const input of [[arc,left,right],[right,back,arc,left],[left,arc,back,right,arc]]){
      const {network:g}=await computeAuditedAlgebraicNetwork(input,opts)
      assert.deepEqual(g,await computeAlgebraicNetwork(input,opts))
      assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[5,3,1])
      const reference=await computeAlgebraicNetwork(input,{...opts,maxAngularBits:192})
      for(const f of ['edges','walks','faces'])assert.deepEqual(g[f],reference[f])
      assert.equal(g.angleBounds.length,input.length-2)
      for(const bound of g.angleBounds){
        assert.equal(bound.bits,96)
        assert.notEqual(bound.start,bound.end)
        const ids=[bound.start,bound.end]
        if(input[bound.source].clockwise)ids.reverse()
        for(const [i,id] of ids.entries()){
          const p=g.points[id],den=66887831986320740963243483614n-BigInt(i)
          assert.equal(BigInt(p.y)*den,(BigInt(2*R)*BigInt(p.w)<<BigInt(-g.exponent))+BigInt(p.x))
        }
      }
    }
  })
  test('one admissible fraction cannot represent two phases under '+angularContacts,async()=>{
    for(const input of [[arc,left,line(1404464416989400)],[line(1404464416989400),back,left]]){
      for(const run of [computeAlgebraicNetwork,computeAuditedAlgebraicNetwork]){
        await assert.rejects(run(input,opts),err=>err.details?.code==='precision_exhausted')
        const result=await run(input,{...opts,maxAngularBits:192})
        assert.equal((result.network??result).points.length,5)
      }
    }
  })
}
