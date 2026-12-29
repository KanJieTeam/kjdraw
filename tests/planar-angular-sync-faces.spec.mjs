import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAuditedAlgebraicNetwork as run} from '../packages/kjdraw-sdk/src/index.js'
const R=2**28,r=5334481812020185*2**-147,deg=4775676464344631*2**-141
const base={center:[-R,0,0],radius:R,startAngle:r,endAngle:r}
const arc={...base,endAngleDegrees:deg,clockwise:false}
const line=A=>({start:[-A/2**90,R*r,0],end:[1e15/2**35,2*R*r,0],bulge:0})
const left=line(1404464416988700),right=line(1404464416989900)
const low={angularWitness:'compact',maxAngularBits:96}
const ring=radius=>[0,Math.PI].map((startAngle,i)=>({...base,radius,startAngle,endAngle:i?0:Math.PI,clockwise:false}))
const input=[arc,{...arc,clockwise:true},left,right,...ring(R/2),...ring(2*R)]

// Walk signatures count the directed uses of each original curve.
// 0 and 1 close the middle circle. The two segments meet outside it.
// They split its exterior again and have dangling ends on the inside.
// The innermost and outermost complete circles each have two halves.
const expected=[
  'outside/67',
  '67/11123',
  '01123/',
  '0111112233/45',
  '45/',
].sort()

for(const mirror of [false,true])for(const angularContacts of ['support','occupied'])
test('synchronous arc preserves nested shells and the small exterior face, mirror='+mirror+' '+angularContacts,async()=>{
  const reflect=([x,y,z])=>[x,-y,z]
  const shapes=mirror?input.map(s=>'center' in s ? {
    ...s,startAngle:-s.startAngle,endAngle:-s.endAngle,clockwise:!s.clockwise,
    ...(s.endAngleDegrees===undefined?{}:{endAngleDegrees:-s.endAngleDegrees}),
  } : {start:reflect(s.start),end:reflect(s.end),bulge:0}):input
  for (const ids of [[0,1,2,3,4,5,6,7],[7,6,5,4,3,2,1,0],[2,4,0,7,1,6,3,5]]) {
    const curves=ids.map(i=>shapes[i])
    const {network:g}=await run(curves,{...low,angularContacts})
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[13,14,7,5])
    const walk=id=>id===null?'outside':g.walks[id].map(d=>{
      const edge=g.edges[Math.floor(d/2)]
      assert.equal(edge.uses.length,1)
      return ids[edge.uses[0].source]
    }).sort().join('')
    assert.deepEqual(g.faces.map(f=>walk(f.shell)+'/'+f.holes.map(walk).join(',')).sort(),expected)
    const {network:ref}=await run(curves,{...low,angularContacts,maxAngularBits:192})
    for(const field of ['edges','walks','faces'])assert.deepEqual(g[field],ref[field])
    const bad=curves.map((s,i)=>ids[i]===3?{...s,start:[-1404464416989400/2**90,s.start[1],0]}:s)
    await assert.rejects(run(bad,{...low,angularContacts}),e=>e.details?.code==='precision_exhausted')
  }
})
