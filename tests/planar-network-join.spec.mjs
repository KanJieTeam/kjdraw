import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join,computeAuditedAlgebraicNetwork as single}
  from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const line=(a,b,c,d,bulge=0)=>({start:[a,b,0],end:[c,d,0],bulge})
const circle=(x,y,radius)=>({center:[x,y,0],radius,clockwise:false})
const policy={axis:'x',cuts:[0]}
const bad=e=>e.details?.code==='invalid_input'
const unsupported=e=>e.details?.code==='unsupported_geometry'
const verify=(curves,g)=>{
  const raw=curves.map(c=>'center' in c?c:[...c.start.slice(0,2),c.bulge,...c.end.slice(0,2)])
  const graph=JSON.parse(JSON.stringify(g))
  checkNetwork(raw,graph)
  auditNetwork(raw,graph)
}

for(const axis of ['x','y']) {
  test('joined '+axis+' slabs recover faces spanning the cuts and nested holes',async()=>{
    const rect=(w,h)=>[line(-w,-h,w,-h),line(w,-h,w,h),line(w,h,-w,h),line(-w,h,-w,-h)]
    const curves=[...rect(20,20),...rect(10,10),circle(6,6,2),
      line(5,6,7,6),line(7,6,5,6),circle(-6,-6,1),line(14,12,15,15)]
    const {network:g,blocks}=await join(curves,{axis,cuts:[-3,-2,0,1.25,3]})
    assert.equal(blocks,6)
    assert.equal(g.faces.length,5)
    assert.deepEqual(g.faces.map(f=>f.holes.length).sort(),[0,1,1,2,2])
    assert.ok(Object.isFrozen(g.sources[0].start) && Object.isFrozen(g.faces[0].holes))
    assert.deepEqual(g.sources,curves)
    verify(curves,g)
  })
}

test('join keeps coincident uses, radical points, major bulges and native angular bounds',async()=>{
  const curves=[line(-20,1,20,1),line(11,1,6,1),line(9,1,4,1),
    circle(-9,0,3),line(8,-3,10,-3,2),{...circle(7,0,2),startAngle:-0.315,endAngle:2}]
  const {network:g}=await join(curves,{axis:'x',cuts:[-2.75,0.5,1]})
  assert.equal(g.angleBounds[0].source,5)
  assert.ok(g.edges.some(e=>e.uses.length===3))
  verify(curves,g)
})

test('nonuniform seam exponents preserve original coordinates and direction',async()=>{
  const curves=[line(8,1,-8,0),line(6,-1,6,2),line(-6,-1,-6,2)]
  const {network:g}=await join(curves,{axis:'x',cuts:[-1.5,0,2**-46]})
  assert.equal(g.exponent,0)
  assert.equal(g.points.length,8)
  assert.equal(g.edges.length,7)
  verify(curves,g)
})

test('non-binary intersections, coincidence, contact and major arcs survive joins',async()=>{
  for(const c of [
    [line(-1,0,2,1)], [line(-1,0,1,Number.MIN_VALUE)], [line(-1,1,1,1+Number.EPSILON)],
    [line(-2,0,2,0),line(-2,1,2,-1)], [line(0,0,0,2)],
    [line(-1,0,1,0),circle(1,0,1)], [line(-1,0,1,0),line(2,0,2,4,2)]
  ]) verify(c,(await join(c,policy)).network)
  await assert.rejects(join([line(1,0,2,0)],policy),unsupported)
})

for(const axis of ['x','y']){
  test('whole-source overlay preserves poles, nested faces and true vertices on '+axis,async()=>{
    const c=[circle(0,0,10),circle(0,0,7),circle(-2,0,2),circle(2,0,2),
      line(0,-4,0,4),line(0,2,0,-2),line(-3,0,3,0),line(2,0,-2,0),
      {...circle(0,0,5),startAngle:-0.375,endAngle:2.5}]
    const {network:g}=await join(c,{axis,cuts:[-2,0,2]})
    verify(c,g)
    assert.equal(g.angleBounds[0].source,8)
    assert.deepEqual(g.sources,c)
    assert.ok(g.edges.every(e=>e.uses.every(u=>u.source<c.length)))
  })

  test('touching a full circle never leaves an artificial vertex on '+axis,async()=>{
    const c=[circle(0,0,3),{...circle(0,0,3),clockwise:true}]
    const {network:g}=await join(c,{axis,cuts:[-3,-2,0,2,3]})
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[2,2,2])
    assert.ok(g.edges.every(e=>e.uses.length===2))
    verify(c,g)
  })
}

test('a line along the separator retains the full directed multiset',async()=>{
  const c=[line(0,0,0,10),line(0,8,0,2),line(0,4,0,9),line(0,4,0,9)]
  const {network:g}=await join(c,policy)
  assert.equal(g.edges.length,5)
  assert.equal(g.faces.length,1)
  assert.deepEqual(g.edges.map(e=>e.uses.length).sort(),[1,1,2,3,4])
  verify(c,g)
})

test('alternate slabs with empty interiors preserve reversed large arcs and point bridges',async()=>{
  const c=[line(-3,0,3,0,3),line(3,0,-3,0,-3),line(-2,-1,-2,4),circle(0,0,11)]
  const {network:g}=await join(c,{axis:'y',cuts:[-9,-8,-5,-1,0,1,3,4]})
  verify(c,g)
})

test('input normalization and policy snapshot precede an asynchronous slab',async()=>{
  const curves=[line(-1,0,1,0),line(0.5,-1,0.5,1)]
  const saved=structuredClone(curves)
  for(const options of [null,{}, {...policy,axis:'z'},{...policy,cuts:[NaN]},
    {...policy,cuts:[0,0]},{...policy,cuts:[1,0]},{...policy,cuts:[]},
    {...policy,maxSubdivisions:0}]) await assert.rejects(join(curves,options),bad)
  const options={axis:'x',cuts:[0,0.25],maxSubdivisions:6}
  const promise=join(curves,options)
  curves[1].start[0]=Infinity
  options.cuts.length=0
  options.maxSubdivisions=1
  const result=await promise
  assert.equal(result.blocks,3)
  assert.deepEqual(result.network.sources,saved)
  verify(saved,result.network)
})

test('fence uses are charged per slab with the original budget ceiling',async()=>{
  const curves=[]
  for(let i=1;i<=6;i++) curves.push(line(0,i,7,i),line(i,0,i,7))
  const options={axis:'x',cuts:[3.5],maxSubdivisions:50}
  await assert.rejects(single(curves,{maxSubdivisions:50}),unsupported)
  await assert.rejects(join(curves,{...options,maxSubdivisions:49}),unsupported)
  const {network:g}=await join(curves,options)
  assert.equal(g.edges.length,84)
  assert.equal(g.faces.length,26)
  verify(curves,g)
})

test('dense diagonal mesh retries exterior tails without losing grid crossings',async()=>{
  const lines=[]
  for(let k=1;k<=12;k++) for(const m of [-1,1]){
    lines.push(line(-13,2*k-13-m*13,13,2*k-13+m*13))
  }
  lines.push(circle(0,0,39))
  for(const c of [lines,lines.map(s=>'center' in s?s:{...s,start:s.end,end:s.start})]){
    const options={axis:'x',cuts:[0.25],maxSubdivisions:260}
    const {network:g}=await join(c,options)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[194,314,123])
    assert.deepEqual(g.sources,c)
    verify(c,g)
    await assert.rejects(join(c,{...options,maxSubdivisions:120}),unsupported)
  }
})
