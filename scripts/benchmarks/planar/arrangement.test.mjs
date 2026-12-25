import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {test} from 'node:test'
import {arrangementCases,reverseRing,tightReplayCases} from './arrangement-cases.mjs'
import {assess,regroup,rotatedRequest,restoredReference} from './arrangement-check.mjs'

const fixtures=[...arrangementCases()]
const select=id=>fixtures.find(f=>f.id===id)

// For |bulge| <= 1 the arc projects inside the chord. Its normal displacement
// stays between zero and the signed sagitta. These boxes deliberately overbound
// arcs. Disjoint boxes rule out every non-adjacent source-edge intersection.
function inspectSource(vertices) {
  const [x0,y0]=vertices[0]
  let signed=0
  const boxes=vertices.map(([x,y,k],i)=>{
    assert.ok([x,y,k].every(Number.isFinite) && Math.abs(k)<=1)
    const [u,v]=vertices[(i+1)%vertices.length]
    const dx=u-x,dy=v-y
    assert.ok(Math.hypot(dx,dy)>1e-7)
    signed+=((x-x0)*(v-y0)-(y-y0)*(u-x0))/2
    if(k) {
      const angle=4*Math.atan(k)
      const r=Math.hypot(dx,dy)/(2*Math.sin(angle/2))
      signed+=r*r*(angle-Math.sin(angle))/2
    }
    return [Math.min(x,u)+Math.min(0,dy*k/2),Math.min(y,v)+Math.min(0,-dx*k/2),
      Math.max(x,u)+Math.max(0,dy*k/2),Math.max(y,v)+Math.max(0,-dx*k/2)]
  })
  assert.ok(signed>0)
  assert.equal(new Set(vertices.map(([x,y])=>x+','+y)).size,vertices.length)
  for(let i=0;i<boxes.length;i++) for(let j=i+2;j<boxes.length;j++) {
    if(i===0 && j===boxes.length-1) continue
    const a=boxes[i],b=boxes[j]
    assert.ok(a[2]<b[0] || b[2]<a[0] || a[3]<b[1] || b[3]<a[1],JSON.stringify({vertices,i,j}))
  }
}

test('the fixed corpus preserves simple CCW sources and all winding variants',()=>{
  assert.equal(fixtures.length,1968)
  assert.equal(new Set(fixtures.map(f=>f.id)).size,fixtures.length)
  assert.equal(new Set(fixtures.map(f=>f.oracle.id)).size,492)
  const hash=createHash('sha256')
  for(const f of fixtures) {
    hash.update(JSON.stringify(f.request)+'\n')
    for(const [i,ring] of f.oracle.contours.entries()) {
      inspectSource(ring)
      const reversed=f.order==='cw-both' || f.order===(i?'cw-b':'cw-a')
      assert.deepEqual(reversed?reverseRing(f.request.contours[i]):f.request.contours[i],ring)
    }
    assert.equal(rotatedRequest(f).id,f.oracle.id)
  }
  assert.equal(hash.digest('hex'),'d3039f7e97c5ba961ec11b247aa42115688e84774163f88c9b8b60212ac3bb0b')
})

test('a newly created point contact fails even when the displacement is within tolerance',()=>{
  const f=select('unit-line-line-gap-union-ccw')
  const contours=f.request.contours.map(vertices=>({hole:false,vertices}))
  const ref={id:f.oracle.id,ok:true,contours,holes:0,exteriors:2,cgalComponents:2,
    area:8*Math.PI+4*(3-2**-25)}
  assert.equal(assess(f,ref,ref).status,'verified_checked')
  const output=structuredClone(ref)
  output.contours[0].vertices.splice(1,0,[-2,0,0])
  output.contours[1].vertices[3][1]=0
  const result=assess(f,ref,output)
  assert.equal(result.status,'silent_wrong')
  assert.deepEqual(result.errors.mismatch,['positive gap closed'])
  assert.equal(assess(f,ref,{refusal:'precision exhausted'}).status,'refused')
  assert.equal(assess(f,{...ref,ok:false},output).status,'oracle_unresolved')
})

test('two touching lobes preserve every directed edge, including negative arcs',()=>{
  const f=select('unit-two-pinches-difference-ccw')
  const t=Math.tan(Math.PI/8)
  const a=[0,4,t], b=[-4,0,0], c=[0,0,0], d=[4,0,t]
  const e=[0,4,-t], g=[2,2,-t], h=[0,0,-t], j=[-2,2,-t]
  const ref={id:f.oracle.id,ok:true,holes:1,exteriors:1,cgalComponents:1,area:4*Math.PI,
    contours:[{hole:false,vertices:[a,b,c,d]},{hole:true,vertices:[e,g,h,j]}]}
  const engine={area:ref.area,contours:[{hole:false,vertices:[a,b,h,j]},{hole:false,vertices:[c,d,e,g]}]}
  const verdict=assess(f,ref,engine)
  assert.equal(verdict.status,'verified_checked')
  assert.ok(verdict.rawMismatch.includes('topology'))
  const broken=structuredClone(engine)
  broken.contours[0].vertices.reverse()
  assert.equal(regroup(ref,broken.contours),null)
  assert.equal(assess(f,ref,broken).status,'silent_wrong')
})

test('a rotated oracle replay cannot hide area or topology inconsistencies',()=>{
  const f=select('world-same-cap-union-ccw')
  const raw={id:f.oracle.id,ok:true,exteriors:1,holes:0,cgalComponents:1,area:8*Math.PI}
  const replay={...raw,area:16*Math.PI,contours:[{hole:false,vertices:rotatedRequest(f).contours[0]}]}
  assert.deepEqual(restoredReference(f,raw,replay).contours[0].vertices,f.oracle.contours[0])
  assert.equal(restoredReference(f,raw,{...replay,area:0}),null)
  assert.equal(restoredReference(f,raw,{...replay,holes:1}),null)
})

test('tight replay changes only the tolerance of the fixed 32 short-edge cases',()=>{
  const cases=[...tightReplayCases()]
  assert.equal(cases.length,32)
  for(const f of cases) {
    const standard=select(f.id)
    assert.equal(standard.request.tolerance,1e-7)
    assert.equal(f.request.tolerance,1e-8)
    assert.equal(f.oracle.tolerance,1e-8)
    assert.deepEqual({...f.request,tolerance:1e-7},standard.request)
    assert.deepEqual({...f.oracle,tolerance:1e-7},standard.oracle)
  }
})

// Keep all original tolerances. An exactly represented result can
// contain a nonzero straight chord shorter than the sampling tolerance.
test('positive sub-tolerance lines need exact set agreement and the full reference checks',async()=>{
  const {judge}=await import('./mixed-check.mjs')
  let count=0
  for(const f of fixtures) {
    if(f.family!=='line-line-cross' || f.request.operation==='union') continue
    const {scale:s,origin:o}=f, h=2**-25
    const cap=[[-4*s,0,0],[4*s,0,1]]
    const thin=[[-2*s,0,0],[2*s,0,0],[2*s,h,0],[-2*s,h,0]]
    const cut=[[-4*s,0,0],[-2*s,0,0],[-2*s,h,0],[2*s,h,0],[2*s,0,0],[4*s,0,1]]
    const intersection=f.request.operation==='intersection'
    const area=intersection ? 4*s*h : 8*Math.PI*s*s-4*s*h
    const engine=points=>({area,contours:[{hole:false,vertices:points.map(([x,y,k])=>[x+o,y-o,k])}]})
    const correct=engine(intersection?thin:cut)
    const oracle={id:f.oracle.id,ok:true,exteriors:1,holes:0,...correct}
    assert.equal(f.request.tolerance,1e-7)
    assert.equal(judge(f.oracle,oracle,correct).errors.engine,'collapsed segment')
    const result=assess(f,oracle,correct)
    assert.equal(result.status,'verified_checked',f.id)
    assert.equal(result.shortLineProof.status,'verified_exact')
    const forged=structuredClone(correct)
    for(const p of forged.contours[0].vertices)p[1]+=2**-26
    const omitted=intersection?{area:0,contours:[]}:engine(cap)
    const wrongArea={...correct,area:area+1}
    const shortArc=structuredClone(correct)
    shortArc.contours[0].vertices[1][2]=0.5
    for(const bad of [forged,omitted,wrongArea,shortArc]){
      assert.equal(assess(f,oracle,bad).status,'silent_wrong',f.id)
    }
    count++
  }
  assert.equal(count,32)
})

test('implicit arc junctions must be exact and preserve the full CGAL walk',async()=>{
  const {computePlanarContours}=await import('../../../packages/kjdraw-sdk/src/planar-contours.js')
  const teeth=[[-3,0,0],[3,0,0],[3,1,1],[1,1,0],[-1,1,1],[-3,1,0]]
  const roof=[[-4,2,0],[4,2,0],[4,3,0],[-4,3,0]]
  const request={operation:'union',id:'tips',contours:[teeth,roof],tolerance:1e-7}
  const f={request,oracle:request}
  const ring=v=>({closed:true,vertices:v.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
  const out=await computePlanarContours({operation:'union',contours:request.contours.map(ring),tolerance:1e-7})
  const engine={area:out.area,contours:out.contours.map(r=>({hole:r.hole,
    vertices:r.vertices.map(v=>[v.point[0],v.point[1],v.bulge??0])}))}
  const t=Math.tan(Math.PI/8)
  const reference={id:'tips',ok:true,area:14+Math.PI,exteriors:1,holes:1,contours:[
    {hole:false,vertices:[[-3,0,0],[3,0,0],[3,1,t],[2,2,0],[4,2,0],[4,3,0],[-4,3,0],[-4,2,0],[-2,2,t],[-3,1,0]]},
    {hole:true,vertices:[[-2,2,0],[2,2,t],[1,1,0],[-1,1,t]]}
  ]}
  const verdict=assess(f,reference,engine)
  assert.equal(verdict.status,'verified_checked')
  assert.match(verdict.representation,/exact semicircle midpoints/)
  const shifted=structuredClone(reference)
  for(const r of shifted.contours)for(const v of r.vertices)if(v[0]===2 && v[1]===2)v[1]+=2**-50
  assert.equal(assess(f,shifted,engine).status,'silent_wrong')
  const broken=structuredClone(engine)
  broken.contours.flatMap(c=>c.vertices).find(v=>v[2]===1)[2]-=2**-53
  assert.equal(assess(f,reference,broken).status,'silent_wrong')
})
