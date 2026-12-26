import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// Match two partial products whose first-quadrant slopes are reciprocal.
// Order the factors to keep the vertices small. Centers and radii below
// are in sixteenths of the integer vertex grid.
const templates=[
  {
    denominator:128,numerators:[16,24,32,36,29,32,36],
    center16:[7,8],radius16:292825,
    points:[[-8148,16388],[-14980,10514],[-18148,-2362],[-8148,-16387],
      [10860,-14731],[18284,-811],[10860,14732]]
  },
  {
    denominator:256,numerators:[8,32,64,72,32,33,32,64,72],
    center16:[-1,8],radius16:1132625,
    points:[[-49261,50838],[-55213,44302],[-69661,12588],[-49261,-50837],
      [22739,-67037],[51971,-48063],[68867,-16383],[68339,18463],[22739,67038]]
  }
]

function verifyCircle({denominator,numerators,center16,radius16,points}) {
  const d=BigInt(denominator),[cx,cy]=center16.map(BigInt)
  assert.ok(d>0n && (d&(d-1n))===0n)
  assert.equal(points.length,numerators.length)
  assert.equal(new Set(points.map(p=>p.join())).size,points.length)
  const radial=points.map(([x,y])=>[16n*BigInt(x)-cx,16n*BigInt(y)-cy])
  let re=1n,im=0n
  for (const [i,value] of numerators.entries()) {
    const p=BigInt(value)
    assert.ok(p>0n && p<d)
    const [x,y]=radial[i],[u,v]=radial[(i+1)%points.length]
    assert.equal(x*x+y*y,BigInt(radius16)**2n)
    assert.ok(x*v-y*u>0n)
    // The midpoint plus (d²-p²)/(4pd) times the left normal of
    // the chord is the common center. Both incident CCW tangents
    // at (x,y) therefore have direction (-y,x), including the seam.
    assert.equal(2n*p*d*(x+u),(d*d-p*p)*(v-y))
    assert.equal(2n*p*d*(y+v),(d*d-p*p)*(x-u))

    // Each factor advances by atan(p/d) in (0,pi/4). Staying in
    // quadrant I until the final +i axis excludes extra revolutions.
    const next=re*d-im*p
    im=im*d+re*p
    re=next
    assert.ok(im>0n)
    if (i+1<points.length) assert.ok(re>0n)
  }
  assert.equal(re,0n)
}

for (const circle of templates) {
  const {points,numerators,denominator}=circle,n=points.length
  test(`${n} positive dyadic bulges trace one smooth simple circle`,()=>verifyCircle(circle))

  test(`sweep preserves the exact ${n}-arc circle in either direction`,async()=>{
    for (const sense of [1,-1]) {
      const raw=points.map((a,i)=>{
        const b=points[(i+1)%n],k=numerators[i]/denominator
        return sense===1?[...a,k,...b]:[...b,-k,...a]
      })
      const graph=await computeAlgebraicNetwork(raw.map(([x,y,bulge,u,v])=>
        ({start:[x,y,0],bulge,end:[u,v,0]})))
      const proof=auditSweep(raw,graph)
      const {candidate,result}=proof
      assert.equal(result.status,'preserved')
      assert.equal(result.size,n)
      assert.equal(result.topology.faces,2)
      assert.equal(result.drift.upper.mantissa,'0')
      assert.equal(graph.edges.length,n)
      const sources=new Set()
      for (const [i,{from,to,uses}] of graph.edges.entries()) {
        assert.equal(uses.length,1)
        const [{source,reverse}]=uses
        sources.add(source)
        const [a,b]=reverse?[to,from]:[from,to]
        const k=candidate.bulges[i]*(reverse?-1:1)
        assert.deepEqual([...candidate.points[a],k,...candidate.points[b]],raw[source])
      }
      assert.equal(sources.size,n)
      assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
    }
  })
}
