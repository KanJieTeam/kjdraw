import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'
import {ringTemplate,ringCenter16} from './algebraic-audit-sweep-polygon.mjs'

// Replace the two 1/4 bulges of the 13-arc circle, then split 29/128.
// (8+i)(128+29i)(512+43i)(2048+121i) = 65610025 (4+i)^2
// (128+3i)(256+33i)(1024+73i) = 258505 (128+29i)
// Reorder the first set of turns before the second split. The radius
// in sixteenths is 5^6 * 13^2 * 17 * 41 * 53 * 293, then 97 times that.
const templates=[
  {
    n:15,center16:[1,0],radius16:28581367140625,
    numerators:[121,464,264,256,64,236,172,264,64,256,256,264,236,64,256],
    points:[
      [1218639708911,-1306105503600],[1490300715759,-984884817264],
      [1702689833711,540223710000],[1218639708911,1306105503600],
      [447739773711,1729312991250],[228716768783,1771632853146],
      [-579735101937,1689645388314],[-1103223271921,1404952931226],
      [-1650614946289,682982156250],[-1722867727089,471933386850],
      [-1739272326289,-407340277500],[-1334134946289,-1187888156250],
      [-579735101937,-1689645388314],[228716768783,-1771632853146],
      [447739773711,-1729312991250]
    ]
  },
  {
    n:17,center16:[-1,-8],radius16:2772392612640625,
    numerators:[121,48,264,146,264,256,64,236,172,264,64,256,256,264,236,64,256],
    points:[
      [14828015179989,172638916775587],[-25957839681323,171319164656803],
      [-41878620269099,168137582901571],[-118983081991211,125964645117187],
      [-149570946311211,87479126877187],[-173251177338411,2845201307587],
      [-153613620661211,-80168080724063],[-142424155397403,-98688528102119],
      [-83971686332699,-151567877579879],[-29447098373403,-170754016108007],
      [58115256258789,-163238116289063],[78007198407589,-154722146495663],
      [142381201188789,-98750489455313],[172246718758789,-18844985976563],
      [159337249584517,68086022900941],[112690975455621,131623742806861],
      [95407450078789,144642608138437]
    ]
  }
]

const denominator=2048
// Keep both the synthetic degree arcs and their images in SDK range.
const unit=2**-40

function integer(x) {
  assert.ok(Number.isSafeInteger(x))
  return BigInt(x)
}

function verifyCircle({n,center,radius,points,bulges}) {
  assert.equal(points.length,n)
  assert.equal(bulges.length,n)
  assert.equal(new Set(points.map(p=>p.join())).size,n)
  // Lift the actual binary64 inputs to sixteenths before subtraction.
  const lift=x=>integer(x*16/unit)
  const [cx,cy]=center.map(lift),rr=lift(radius)**2n,d=BigInt(denominator)
  const rays=points.map(([x,y])=>[lift(x)-cx,lift(y)-cy])
  let wraps=0
  for (const [i,k] of bulges.entries()) {
    const p=integer(k*denominator),[x,y]=rays[i],[u,v]=rays[(i+1)%n]
    assert.ok(p>0n && p<d)
    assert.equal(x*x+y*y,rr)
    // Check the center from each directed chord and its own bulge.
    // Both incident CCW tangents at (x,y) then point along (-y,x).
    const c=d*d-p*p,s=2n*d*p
    assert.equal(s*(x+u),c*(v-y))
    assert.equal(s*(y+v),c*(x-u))
    assert.ok(x*v-y*u>0n)
    // Each minor arc has at most one crossing of the horizontal axis.
    // An upward crossing is on the positive ray, including at the seam.
    assert.notEqual(y,0n)
    if (y<0n && v>0n) wraps++
  }
  assert.equal(wraps,1)
}

// Bind the independent CCW coordinates to source incidences even when
// the SDK stores an edge in reverse. No geometric predicate is needed.
function image(graph,{n,points,bulges},clockwise=false) {
  assert.equal(graph.points.length,n)
  assert.equal(graph.edges.length,n)
  const starts=[],ends=[],vertices=[],turns=[]
  for (const {from,to,uses} of graph.edges) {
    assert.equal(uses.length,1)
    const [{source,reverse}]=uses
    assert.ok(Number.isInteger(source) && source>=0 && source<n)
    assert.equal(starts[source],undefined)
    const flip=reverse!==clockwise
    starts[source]=flip?to:from
    ends[source]=flip?from:to
    turns.push(flip?-bulges[source]:bulges[source])
  }
  for (let i=0;i<n;i++) {
    assert.equal(ends[i],starts[(i+1)%n])
    vertices[starts[i]]=points[i]
  }
  assert.equal(new Set(starts).size,n)
  return {points:vertices,bulges:turns}
}

for (const {n,center16,radius16,points,numerators} of templates) {
  const circle={
    n,center:center16.map(x=>x*unit/16),radius:radius16*unit/16,
    points:points.map(p=>p.map(x=>x*unit)),bulges:numerators.map(p=>p/denominator)
  }
  const topology={vertices:n,edges:n,halfEdges:2*n,walks:2,faces:2,components:1}
  test(`${n} binary64 minor arcs close smoothly on one circle exactly once`,()=>{
    verifyCircle(circle)
    assert.deepEqual(ringTemplate(n),points.map((p,i)=>[...p,circle.bulges[i]]))
    assert.deepEqual(ringCenter16(n),center16)
  })

  test(`sweep preserves the exact ${n}-arc circle in both directions`,async()=>{
    for (const clockwise of [false,true]) {
      const raw=circle.points.map((a,i)=>{
        const b=circle.points[(i+1)%n],k=circle.bulges[i]
        return clockwise?[...b,-k,...a]:[...a,k,...b]
      })
      const graph=await computeAlgebraicNetwork(raw.map(([x,y,bulge,u,v])=>
        ({start:[x,y,0],bulge,end:[u,v,0]})))
      const {candidate,result}=auditSweep(raw,graph)
      assert.deepEqual(candidate,image(graph,circle,clockwise))
      assert.equal(result.status,'preserved')
      assert.deepEqual(result.topology,topology)
      assert.equal(result.drift.upper.mantissa,'0')
    }
  })

  test(`${n} mixed degree spans replay with an independent dyadic circle`,async()=>{
    const cuts=[0,15,30,45,60,69,90,120,150,180,210,240,270,300,330,360]
    if (n===17) cuts.splice(7,1,105,120,135)
    const raw=cuts.slice(1).map((b,i)=>{
      const a=cuts[i]
      return {center:[...circle.center,0],radius:circle.radius,clockwise:false,
        startAngleDegrees:a,endAngleDegrees:b,startAngle:a*Math.PI/180,endAngle:b*Math.PI/180}
    })
    const graph=await computeAlgebraicNetwork(structuredClone(raw))
    const generated=auditSweep(raw,graph)
    assert.equal(generated.result.status,'constructed')
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(generated))),generated)
    const {base,labels,path}=generated
    const {upper}=verifyRecoveryBase(raw,graph,auditNetwork(raw,graph),base)
    const candidate=image(graph,circle)
    const drift=recoveryDrift(graph,base,candidate,upper)
    const result={status:'constructed',size:n,topology,drift}
    const proof={base,labels,path,bound:null,candidate,result}
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
  })
}
