import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

test('coincident degree and radian ARC copies accept 131072 uses and reject 131073',async()=>{
  const arc=(a,b,clockwise=false)=>({
    center:[0,0,0],radius:1,clockwise,startAngle:a*Math.PI/180,endAngle:b*Math.PI/180,
    startAngleDegrees:a,endAngleDegrees:b,
  })
  // All four encodings cover the same 45 to 90 degree interval.
  const radians=arc(90,45,true), mixed=arc(405,90)
  delete radians.startAngleDegrees
  delete radians.endAngleDegrees
  delete mixed.endAngleDegrees
  const variants=[arc(45,90),radians,mixed,arc(450,405,true)]
  const copies=Array.from({length:511},(_,i)=>({...variants[i%4]}))
  const phase=i=>45+i*45/256
  const pieces=Array.from({length:256},(_,i)=>arc(phase(i),phase(i+1)))
  const input=[...copies,...pieces]
  const g=await computeAlgebraicNetwork(input)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[257,256,1,1])
  const {start,end}=g.angleBounds[0]
  for(const [i,b] of g.angleBounds.slice(0,copies.length).entries())
    assert.deepEqual([b.start,b.end],i%2?[end,start]:[start,end])

  // Every interval has 511 full-length sources and one local source.
  const counts=new Uint16Array(input.length)
  for(const edge of g.edges){
    assert.equal(edge.uses.length,512)
    for(const u of edge.uses) counts[u.source]++
  }
  assert.equal(counts.reduce((sum,n)=>sum+n,0),131072)
  assert.ok(counts.every((n,i)=>n===(i<copies.length?256:1)))

  // The reversed first piece adds one use without introducing a cut.
  const extra=arc(phase(1),45,true)
  delete extra.endAngleDegrees
  await assert.rejects(computeAlgebraicNetwork([...input,extra]),
    e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
})
