import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const circle=(x,y,radius,clockwise=false)=>({center:[x,y,0],radius,clockwise})
const refuse=e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget'
async function threshold(curves,axis,cuts,maxSubdivisions) {
  const options={axis,cuts,maxSubdivisions}
  const {network:g,blocks}=await join(curves,options)
  assert.equal(blocks,cuts.length+1)
  assert.deepEqual(g.sources,curves)
  const raw=curves.map(c=>'center' in c?c:[...c.start.slice(0,2),c.bulge,...c.end.slice(0,2)])
  const copy=JSON.parse(JSON.stringify(g))
  checkNetwork(raw,copy)
  auditNetwork(raw,copy)
  await assert.rejects(join(curves,{...options,maxSubdivisions:maxSubdivisions-1}),refuse)
  return g
}

for (const axis of ['x','y']) for (const cut of [1,-1,Number.MIN_VALUE]) {
  test('exact virtual fence '+axis+' = '+cut,async()=>{
    const n=10
    const curves=Array.from({length:n},(_,i)=>circle(axis==='y'?i:0,axis==='x'?i:0,64,!!(i%2)))
    // Each side has n(n-1) incident crossing cuts. All horizontal
    // diameter anchors lie on one side for y and split evenly for x.
    const budget=n*n+(axis==='y'?4:3)*n+1
    const g=await threshold(curves,axis,[cut],budget)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[n*(n+1),2*n*n,n*(n-1)+2])
  })
}
test('shared seam along an offset chord charges all split straight uses on both sides',async()=>{
  const curves=Array.from({length:8},(_,i)=>circle(i,0,64,!!(i%2)))
  const line={start:[-90,1,0],end:[90,1,0],bulge:0}
  // The real line has 17 portions, the longer fence has 19.
  const g=await threshold([...curves,line,line],'y',[1],8*8+16+2*17+19)
  assert.equal(g.edges.filter(e=>e.uses.some(u=>u.source===8)).length,17)
})
test('three slabs count coincident copies and both fences of the middle slab',async()=>{
  const n=8
  const curves=Array.from({length:n*3},(_,i)=>circle(i%n,0,64,i>=n))
  // Outer slabs have n² intervals each, the middle has four per disk.
  const g=await threshold(curves,'y',[-1,1],3*n*n+2*n+1)
  assert.equal(g.edges.length,2*n*n)
  assert.ok(g.edges.every(e=>e.uses.length===3))
})
test('a dense slab cannot borrow spare capacity from empty ones',async()=>{
  const curves=Array.from({length:10},(_,i)=>circle(i,0,64))
  await assert.rejects(join(curves,{axis:'y',cuts:[1,75,80,95],maxSubdivisions:140}),refuse)
})

for (const reverse of [false,true]) test('a near-horizontal ARC tip stays above the virtual fence, reverse='+reverse,async()=>{
  const t=2**-80
  const arc={...circle(0,0,1,reverse),startAngle:reverse?1:t,endAngle:reverse?t:1}
  const curves=[arc,...Array.from({length:10},(_,i)=>circle(300+i,0,64))]
  const g=await threshold(curves,'y',[t],141)
  const b=g.angleBounds[0]
  const p=g.points[reverse?b.end:b.start]
  assert.equal(p.v,'0')
  assert.ok(BigInt(p.y)*(1n<<BigInt(80+g.exponent))>BigInt(p.w))
  assert.equal(reverse?b.endBits:b.startBits,192)
  assert.equal(b.bits,96)
})

test('do not reject a crowded slab until the angular endpoints are placed',async()=>{
  const t=2**-70
  const arcs=Array.from({length:5},(_,i)=>({...circle(4*i,0,1),startAngle:t,endAngle:Math.PI/2}))
  const lines=Array.from({length:6},(_,i)=>({start:[-8,-i-4,0],end:[-2,-i-4,0],bulge:0}))
  const g=await threshold([...arcs,...lines],'y',[t],7)
  for (const tip of g.angleBounds) {
    const p=g.points[tip.start]
    assert.equal(p.v,'0')
    assert.ok(BigInt(p.y)*(1n<<BigInt(70+g.exponent))>BigInt(p.w))
  }
})
