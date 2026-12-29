import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicNetwork as plain, computeAuditedAlgebraicNetwork as audited } from '../packages/kjdraw-sdk/src/index.js'
import { chainWindow } from '../scripts/benchmarks/planar/algebraic-chain-clauses.mjs'
import { checkNetwork } from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import { auditNetwork } from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const opt={angularWitness:'compact',angularContacts:'occupied',maxAngularBits:96,maxContactBranches:1}
const ranked={...opt,contactRecovery:'ranked'}
const source=(...args)=>chainWindow(...args).items.map(i=>i.raw)

test('ranked recovery requires compact witnesses and occupied contacts',async()=>{
  const rows=source(1,[1.4],[],null)
  for(const patch of [{contactRecovery:null},{contactRecovery:'other'},{angularWitness:undefined},{angularContacts:undefined}]) {
    for(const run of [plain,audited])await assert.rejects(run(rows,{...ranked,...patch}),
      e=>e.details?.code==='invalid_input'&&e.details.reason==='invalid contactRecovery')
  }
})

test('successful trials and all-branch results are unchanged',async()=>{
  for(const [rows,limit] of [[source(1,[],[],null),1],[source(2,[1.4],[],null),'all']]){
    const opts={...opt,maxContactBranches:limit}
    assert.deepEqual(await audited(rows,{...opts,contactRecovery:'ranked'}),await audited(rows,opts))
  }
})

async function unchanged(rows){
  for(const run of [plain,audited]){
    let original
    await assert.rejects(run(rows,opt),e=>{
      original=e.details
      return original?.contactSearch==='truncated'&&original.branchesTried===1
    })
    await assert.rejects(run(rows,ranked),e=>{
      assert.deepEqual(e.details,original)
      return true
    })
  }
}
test('incompatible placement retains the original branch budget diagnostic',async()=>{
  await unchanged(source(1,[1.4,-.5],[],null))
})
test('an incompatible component cannot return a partial result',async()=>{
  const good=source(2,[1.4],[],null)
  const bad=source(1,[1.4,-.5],[],null).map(v=>({...v,center:v.center.map(x=>x/2),radius:v.radius/2}))
  await unchanged([...good,...bad])
  await unchanged([...bad,...good])
})

test('2732 independent interior tips on the same circle leave the contact chain intact',async()=>{
  const rows=source(2,[1.4],[],null)
  const {center,radius}=rows[0]
  // Ranking all 2732 independent tips would exceed the 262144-bit island limit.
  for(let i=0;i<1366;i++) rows.push({center,radius,
    startAngle:(1024+2*i)/4096,endAngle:(1025+2*i)/4096,clockwise:false})
  await verifyIndependent(rows)
})

async function verifyIndependent(rows){
  const input=structuredClone(rows)
  await assert.rejects(audited(rows,opt),e=>e.details?.contactSearch==='truncated')
  const {network:g,embedding,audit}=await audited(rows,ranked)
  assert.deepEqual(g,await plain(rows,ranked))
  assert.deepEqual(g.sources,input)
  assert.deepEqual(rows,input)
  const n=rows.length
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components,audit.uses],
    [2*n,n,1,n,n])
  assert.equal(g.faces[0].holes.length,n)
  for(let i=0;i<n;i++){
    const {start,end}=g.angleBounds[i]
    const e=g.edges[i]
    assert.deepEqual(e.uses,[{source:i,reverse:false,half:1}])
    assert.deepEqual([e.from,e.to],[start,end])
  }
  return g
}

test('1025 externally tangent carriers with separated trims keep all directed uses',async()=>{
  const rows=source(2,[1.4],[],null)
  for(let i=0;i<1025;i++) rows.push({center:[6e8+32*i,0,0],radius:16,
    startAngle:.3,endAngle:1.1,clockwise:false})
  await verifyIndependent(rows)
})

function denseTrims(endAngle){
  const rows=source(2,[1.4],[],null)
  for(let i=0;i<513;i++) rows.push({center:[6e8+i,0,0],radius:1024,
    startAngle:.25,endAngle,clockwise:false})
  return rows
}

test('513 crossing carriers with separated trims recover without moving unrelated uses',async()=>{
  await verifyIndependent(denseTrims(.25001))
})

test('overlapping trim boxes do not require a crossing outside the trims',async()=>{
  // All 131328 box pairs overlap. The upper carrier roots have angles
  // at least acos(1/4) on the left disk, beyond this trim.
  await verifyIndependent(denseTrims(1.25))
})

test('513 stationary contacts keep their shared vertex and every directed use',async()=>{
  const rows=source(2,[1.4],[],null)
  for(let i=1;i<=513;i++) rows.push({center:[6e8+i,0,0],radius:i,
    startAngle:.25,endAngle:Math.PI,clockwise:false})
  const input=structuredClone(rows)
  await assert.rejects(audited(rows,opt),e=>e.details?.contactSearch==='truncated')
  const {network:g,embedding,audit}=await audited(rows,ranked)
  assert.deepEqual(g,await plain(rows,ranked))
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components,audit.uses],
    [524,518,1,6,518])
  const copy=JSON.parse(JSON.stringify(g))
  const joint=copy.angleBounds[5].end
  const starts=new Set()
  for(let i=5;i<518;i++){
    const a=copy.angleBounds[i]
    assert.equal(a.end,joint)
    starts.add(a.start)
    assert.deepEqual(copy.edges[i],{from:a.start,to:joint,uses:[{source:i,reverse:false,half:1}]})
  }
  assert.equal(starts.size,513)
  assert.equal(starts.has(joint),false)
  // The two exhaustive readers limit their input to 512 sources.
  // Replay a smaller instance there and check the full star above.
  const small=rows.slice(0,37)
  const sample=JSON.parse(JSON.stringify(await plain(small,ranked)))
  assert.equal(checkNetwork(small,sample,ranked).components,6)
  assert.equal(auditNetwork(small,sample,ranked).uses,37)
  assert.deepEqual(rows,input)
})

test('outward rounding at a common axis cannot merge 513 distinct open tips',async()=>{
  const rows=source(2,[1.4],[],null)
  for(let i=1;i<=513;i++) rows.push({center:[6e8-i,0,0],radius:i,
    startAngle:2**-500,endAngle:Math.PI/2,clockwise:false})
  const g=await verifyIndependent(rows)
  // Binary64 rounds these abscissas to the same tangent point.
  // The witnesses must still be strictly above and to its left.
  for(let i=5;i<rows.length;i++){
    const p=g.points[g.angleBounds[i].start]
    assert.equal(BigInt(p.r)*BigInt(p.u)**2n,0n)
    assert.equal(BigInt(p.r)*BigInt(p.v)**2n,0n)
    const scale=BigInt(p.w)<<BigInt(-g.exponent)
    const gap=600000000n*scale-BigInt(p.x),y=BigInt(p.y)
    assert.ok(gap>0n && y>0n)
    assert.equal(gap*gap+y*y,2n*BigInt(rows[i].radius)*scale*gap)
  }
})

test('1449 nearly tangent tips survive the full motion tree visit limit',async()=>{
  const rows=source(2,[1.4],[],null)
  // A full walk per moving tip would take 1449 * 2897 = 4197753 visits.
  // All carriers touch one point, strictly outside every motion window.
  for(let i=1;i<=1449;i++) rows.push({center:[6e8-i,0,0],radius:i,
    startAngle:2**-500,endAngle:Math.PI/2,clockwise:false})
  const input=structuredClone(rows)
  const {network:g,embedding,audit}=await audited(rows,ranked)
  assert.deepEqual(rows,input)
  assert.deepEqual(g.sources,input)
  const n=rows.length
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components,audit.uses],
    [2*n,n,1,n,n])
  assert.equal(g.faces[0].holes.length,n)
  const endpoints=new Set()
  for(let i=0;i<n;i++){
    const {start,end}=g.angleBounds[i]
    endpoints.add(start)
    endpoints.add(end)
    assert.deepEqual(g.edges[i],{from:start,to:end,uses:[{source:i,reverse:false,half:1}]})
  }
  assert.equal(endpoints.size,2*n)
})

test('1020 isolated arcs leave the original contact chain intact',async()=>{
  const rows=source(2,[1.4],[],null)
  while(rows.length<=1024) rows.push({center:[6e8+3*rows.length,0,0],
    radius:1,startAngle:0,endAngle:Math.PI/2,clockwise:false})
  assert.equal(rows.length,1025)
  await verifyIndependent(rows)
})


// The old all-pairs estimate exceeded 262144 even though only the
// original five arcs compete for positions. Add one crossing segment
// to each of the isolated arcs. Every component must split exactly once.
test('sparse fixed pieces and 600 distinct supports do not consume a dense pair budget',async()=>{
  const rows=source(2,[1.4],[],null)
  const n=600
  for(let i=0;i<n;i++){
    const x=6e8+16*i
    rows.push({center:[x,0,0],radius:5,startAngle:0,endAngle:Math.PI/2,clockwise:false})
    rows.push({start:[x+3,3,0],end:[x+3,5,0],bulge:0})
  }
  await assert.rejects(audited(rows,opt),e=>e.details?.contactSearch==='truncated')
  const {network:g,embedding,audit}=await audited(rows,ranked)
  assert.deepEqual(await plain(rows,ranked),g)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components,audit.uses],
    [10+5*n,5+4*n,1,5+n,5+4*n])
  const incidence=g.points.map(()=>[])
  for(const edge of g.edges){
    assert.equal(edge.uses.length,1)
    for(const p of [edge.from,edge.to])incidence[p].push(edge.uses[0].source)
  }
  const crossings=incidence.flatMap((uses,p)=>uses.length>1?[p]:[])
  assert.equal(crossings.length,n)
  const seen=new Set()
  for(const p of crossings){
    const ids=incidence[p].sort((a,b)=>a-b)
    const i=(ids[0]-5)/2
    assert.ok(Number.isInteger(i)&&i>=0&&i<n&&!seen.has(i))
    seen.add(i)
    assert.deepEqual(ids,[5+2*i,5+2*i,6+2*i,6+2*i])
    const {x,y,u,v,r,w}=g.points[p]
    // The wire may retain a square radical even for rational contacts.
    const scale=BigInt(w)<<BigInt(-g.exponent)
    for(const [a,b,value] of [[x,u,6e8+16*i+3],[y,v,4]]){
      const d=BigInt(value)*scale-BigInt(a)
      assert.equal(d*d,BigInt(r)*BigInt(b)**2n)
      assert.ok(d*BigInt(b)>=0n)
    }
  }
})

// Put an axis-adjacent arc on each participating support, in both directions.
// Its fixed hull already occupies the first fraction in the next tip's cell.
for(const s of [1,-1])for(const j of [0,1,2,3]){
  test('respect the occupied axis frontier on support '+j+' with orientation '+s,async()=>{
    const {items}=chainWindow(2,[1.4],[],null,s)
    const rows=items.map(i=>i.raw),{center,radius}=rows[j],sign=items[j].sy
    rows.push({center,radius,startAngle:sign*2**-130,endAngle:sign*2**-129,clockwise:sign<0})
    const input=structuredClone(rows)
    await assert.rejects(audited(rows,opt),e=>e.details?.contactSearch==='truncated')
    const {network,embedding,audit}=await audited(rows,ranked)
    assert.deepEqual(await plain(rows,ranked),network)
    const reference=await audited(rows,{...opt,maxContactBranches:'all'})
    assert.equal(network.points.length,12)
    assert.equal(network.edges.length,reference.network.edges.length)
    assert.equal(network.faces.length,reference.network.faces.length)
    assert.equal(embedding.components,reference.embedding.components)
    const json=JSON.parse(JSON.stringify(network))
    assert.equal(checkNetwork(rows,json,ranked).components,embedding.components)
    assert.equal(auditNetwork(rows,json,ranked).uses,audit.uses)
    assert.deepEqual(rows,input)
  })
}
