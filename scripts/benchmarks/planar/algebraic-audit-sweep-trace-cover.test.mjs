import assert from 'node:assert/strict'
import {test} from 'node:test'
import {traceCover,verifyTraceCover} from './algebraic-audit-sweep-trace-cover.mjs'
import {verifySeparation,bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'
import {auditSweep} from './algebraic-audit-sweep.mjs'
import {suites} from './algebraic-audit-suites.mjs'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'

const dy=(n,e=0)=>({mantissa:String(n),exponent:e})
const graph={edges:[{from:0,to:1}]}
const stroke=(a,b,k=0)=>({points:[a,b],bulges:[k]})
const json=x=>JSON.parse(JSON.stringify(x))
const witness=(side,numerator)=>({side,edge:0,numerator,denominator:1})
function certify(g,a,b,r) {
  const proof=traceCover(g,a,b,r)
  assert.ok(proof)
  assert.deepEqual(verifyTraceCover(g,a,b,json(proof)),r)
  return proof
}

test('two-sided enclosure survives changing the target edge halfway through one segment',()=>{
  const g={edges:[{from:0,to:1},{from:1,to:2}]}
  const a={points:[[0,0],[6,0],[8,0]],bulges:[0,0]}
  const b={points:[[0,1],[2,1],[8,1]],bulges:[0,0]}
  const p=certify(g,a,b,dy(1025,-10))
  assert.equal(new Set(p.sides[0][0].map(leaf=>leaf[1])).size,2)
  const bad=fn=>{
    const q=json(p)
    fn(q)
    assert.throws(()=>verifyTraceCover(g,a,b,q))
  }
  bad(q=>q.sides.pop())
  bad(q=>q.sides[0].pop())
  bad(q=>q.sides[1][1].shift())
  bad(q=>q.sides[0][0].push([1,0]))
  bad(q=>q.sides[0][0][0][0]=33)
  bad(q=>q.sides[0][0][0][1]=1)
  bad(q=>q.radius=dy(1023,-10))
  bad(q=>q.radius=dy(2,-1))
  assert.equal(traceCover(g,a,b,dy(1023,-10)),null)
  // The same long segment cannot fill a hole in the reverse direction.
  const broken={edges:[{from:0,to:1},{from:2,to:3}]}
  const left={points:[[0,0],[4,0],[4,0],[8,0]],bulges:[0,0]}
  const right={points:[[0,0],[3,0],[5,0],[8,0]],bulges:[0,0]}
  certify(broken,left,right,dy(1))
  assert.equal(traceCover(broken,left,right,dy(1,-1)),null)
})

test('source chord and bulged stroke differ by exactly the sagitta at the apex',()=>{
  // The chord is in the closed sagitta-neighborhood of the curve: project
  // each point vertically to a point of the arc. The apex attains the bound.
  for (const k of [1/8,1/2,1,2,4]) for (const sign of [-1,1]) {
    const a=stroke([-1,0],[1,0],sign*k),b=stroke([-1,0],[1,0])
    const e=Math.log2(k)
    verifySeparation(graph,a,b,witness(0,0),dy(1,e))
    const p=certify(graph,a,b,dy(1025,e-10))
    p.radius=dy(1023,e-10)
    assert.throws(()=>verifyTraceCover(graph,a,b,p),/unproved trace interval/)
    assert.equal(traceCover(graph,a,b,p.radius),null)
  }
})

test('major arc sector is not its complementary minor sector, even on the same circle',()=>{
  for (const s of [1,-1]) {
    const a=stroke([-1,0],[1,0],2*s)
    const b=stroke([-1,0],[1,0],-s/2)
    const forged={radius:dy(1,-10),sides:[[[[1,0],[1,0]]],[[[0,0]]]]}
    assert.throws(()=>verifyTraceCover(graph,a,b,forged),/unproved trace interval/)
    assert.equal(traceCover(graph,a,b,dy(1)),null)
    certify(graph,a,b,dy(3))
  }
})

test('concentric circles require the radius difference even across extreme scales',()=>{
  const g={edges:[{from:0,to:1},{from:1,to:0}]}
  for (const e of [-1074,-640,0,510,1021]) for (const s of [-1,1]) {
    const h=2**e
    const disk=k=>({points:[[-k*h,0],[k*h,0]],bulges:[s,s]})
    const a=disk(1),b=disk(3)
    certify(g,a,b,dy(1,e+1))
    assert.equal(traceCover(g,a,b,dy(3,e-1)),null)
    verifySeparation(g,a,b,witness(0,0),dy(1,e+1))
  }
})

test('offset point, collapsed chord and a translated line have exact dyadic bounds',()=>{
  const a=stroke([0,0],[0,0],-9)
  const b=stroke([3,4],[3,4],8)
  certify(graph,a,b,dy(5))
  assert.equal(traceCover(graph,a,b,dy(9,-1)),null)
  const v=stroke([0,-8],[0,8]),w=stroke([4,-8],[4,8])
  certify(graph,v,w,dy(1,2))
  assert.equal(traceCover(graph,v,w,dy(7,-1)),null)
})

test('an interval on mixed-angle case 480 improves the paired bound by more than eightfold',async()=>{
  const {raw}=Array.from(suites.mixedAngles[0]()).find(f=>f.id==='angle/random/480')
  const graph=await computeAlgebraicNetwork(raw.map(c=>Array.isArray(c)?
    {start:[c[0],c[1],0],bulge:c[2],end:[c[3],c[4],0]}:structuredClone(c)))
  const sweep=auditSweep(raw,graph)
  const interval=bracketHausdorff(raw,graph,sweep)
  const ticks=d=>BigInt(d.mantissa)<<BigInt(8192+d.exponent)
  assert.ok(interval.trace)
  assert.ok(ticks(interval.upper)*8n<ticks(interval.paired.upper))
  assert.ok(ticks(interval.lower)*1001n>ticks(interval.upper)*1000n)
  const read=certificate=>replayHausdorff(raw,graph,json(sweep),certificate)
  assert.deepEqual(read(json(interval)),interval)
  const dropped=json(interval)
  delete dropped.trace
  assert.throws(()=>read(dropped),assert.AssertionError)
  const understated=json(interval)
  understated.trace.radius.exponent--
  assert.throws(()=>read(understated),/unproved trace interval/)
})

// For two full circles a radial correspondence gives the upper bound
// center distance + radius difference. The outer pole of the larger
// circle attains it. Independent 3-4-5 and 5-12-13 directions place
// that pole strictly inside one semicircle at t=dx/(length+dy).
test('translated circles with different radii have the analytic two-sided distance',()=>{
  const g={edges:[{from:0,to:1},{from:1,to:0}]}
  for (const [dx,height,length] of [[3,4,5],[5,12,13]]) for (const e of [-1074,-570,0,514,1018])
    for (const flip of [1,-1]) for (const exchange of [true,false]) {
      const h=2**e
      const a={points:[[-7*h,0],[7*h,0]],bulges:[flip,flip]}
      const b={points:[[(dx-5)*h,height*h],[(dx+5)*h,height*h]],bulges:[-flip,-flip]}
      const pair=exchange?[b,a]:[a,b]
      const exact=dy(length+2,e)
      verifySeparation(g,...pair,{side:Number(exchange),edge:Number(flip<0),
        numerator:-dx*flip,denominator:length+height},exact)
      const p=certify(g,...pair,dy((length+2)*1024+1,e-10))
      p.radius=dy((length+2)*1024-1,e-10)
      assert.throws(()=>verifyTraceCover(g,...pair,p),/unproved trace interval/)
    }
})

test('inner radius alone rules out a false upper bound for a trace inside a circle',()=>{
  // All of the big circle occurs on both sides. Only the extra small
  // circle can force a positive distance. The target also repeats its
  // semicircles so both graphs have the same edges and point indices.
  const g={edges:[{from:0,to:1},{from:1,to:0},{from:2,to:3},{from:3,to:2}]}
  const circles=r=>({points:[[-5,0],[5,0],[-r,0],[r,0]],bulges:[1,1,1,1]})
  const a=circles(5),b=circles(2)
  const p=certify(g,a,b,dy(3))
  p.radius=dy(3071,-10)
  assert.throws(()=>verifyTraceCover(g,a,b,p),/unproved trace interval/)
  assert.equal(traceCover(g,a,b,p.radius),null)
  verifySeparation(g,a,b,{...witness(1,0),edge:2},dy(3))
})
