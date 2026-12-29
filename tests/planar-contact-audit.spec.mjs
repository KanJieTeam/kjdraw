import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicNetwork, computeAuditedAlgebraicNetwork } from '../packages/kjdraw-sdk/src/index.js'
import { checkNetwork } from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import { auditNetwork } from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const circle={center:[0,0,0],radius:1,clockwise:false}
const line=y=>({start:[-2,y,0],end:[2,y,0],bulge:0})
const tuple=s=>'center' in s?s:[s.start[0],s.start[1],s.bulge,s.end[0],s.end[1]]
async function verified(input) {
  const {network,audit,embedding}=await computeAuditedAlgebraicNetwork(input)
  assert.deepEqual(network,await computeAlgebraicNetwork(input))
  assert.ok(Object.isFrozen(audit))
  assert.ok(Object.isFrozen(embedding))
  assert.equal(embedding.method,'fan-and-sections')
  assert.equal(embedding.faces,network.faces.length)
  assert.equal(embedding.halfEdges,2*network.edges.length)
  assert.equal(embedding.components,network.points.length-network.edges.length+network.faces.length-1)
  const graph=JSON.parse(JSON.stringify(network)), raw=input.map(tuple)
  checkNetwork(raw,graph)
  const replay=auditNetwork(raw,graph)
  assert.equal(audit.uses,replay.uses)
  return {network,audit,embedding}
}

test('coaxal arcs keep both common roots and an off-axis crossing',async()=>{
  const arcs=Array.from({length:132},(_,j)=>({
    start:[-1,0,0],end:[1,0,0],bulge:(j%2?1:-1)*(j+1)/64,
  }))
  const {network,audit}=await verified(arcs)
  assert.equal(network.points.length,2)
  assert.equal(network.faces.length,132)
  assert.equal(audit.pairs,1)
  const cut={start:[0,-4,0],end:[0,4,0],bulge:0}
  await verified([cut,...arcs,{...circle,center:[4,5,0]}])
})

test('coincident arcs and incomplete trims in a common tangent pencil',async()=>{
  const rings=Array.from({length:140},(_,j)=>({
    center:[0,j+1,0],radius:j+1,clockwise:false,startAngle:0,endAngle:Math.PI,
  }))
  // All upper semicircles exclude the shared support root (0,0).
  // One lower half reaches it alone, so it still has no interior cut.
  const lower={...rings[0],clockwise:true}
  const {network}=await verified([...rings,lower])
  assert.equal(network.edges.length,141)
  await verified([lower,...rings.reverse(),{...rings[1],clockwise:true},rings[2]])
})

test('the outward ray shortcut preserves reversed sources and inward crossings',async()=>{
  const rings=Array.from({length:66},(_,j)=>({...circle,center:[0,j+1,0],radius:j+1}))
  const rays=Array.from({length:130},(_,j)=>({
    start:[j/256,-1,0],end:[0,0,0],bulge:0,
  }))
  const inward={start:[0,0,0],end:[0,3,0],bulge:0}
  const {network,audit}=await verified([...rings,...rays,inward])
  // The inward ray bisects the innermost disk. Its tail is a bridge.
  assert.equal(network.faces.length,68)
  assert.ok(audit.pairs<250)
  assert.equal(audit.uses,331)
})

test('distant pencils are replayed separately across strict x and y gaps',async()=>{
  for (const [bundles,n,vertical] of [[3,430,false],[4,410,true]]) {
    const input=Array.from({length:n*bundles},(_,i)=>{
      const r=1+Math.floor(i/bundles),d=4000*(i%bundles)
      return {...circle,center:vertical?[0,d+r,0]:[d,r,0],radius:r}
    })
    const {network,audit,embedding}=await computeAuditedAlgebraicNetwork(input)
    assert.deepEqual(network,await computeAlgebraicNetwork(input))
    assert.equal(network.faces.length,n*bundles+1)
    assert.equal(embedding.components,bundles)
    assert.equal(audit.pairs,bundles*(n+1))
    assert.equal(audit.separatedPairs,4*n*n*bundles*(bundles-1)/2)
  }
})

test('projection cuts keep equality, copies and the full contact at the gap',async()=>{
  const arcs=Array.from({length:67},(_,i)=>({...circle,center:[2*i,0,0]}))
  const {network,embedding}=await verified([...arcs,...arcs.slice(0,2)])
  assert.equal(embedding.components,1)
  assert.equal(network.points.length,68)
  assert.equal(network.faces.length,68)
})

test('sparse networks switch from dense pair products to a full atomic sweep',async()=>{
  const {sparseInput,verifySparse}=await import('../scripts/benchmarks/planar/algebraic-contact-sparse.mjs')
  for (const config of [
    {kind:'branches',n:724,line:true},
    {kind:'short',n:1448,tail:'bulge'},
    {kind:'short',n:1447,tail:'circle'},
  ]) {
    const raw=sparseInput(config)
    const {network,audit}=await computeAuditedAlgebraicNetwork(raw)
    assert.equal(audit.method,'atom-sweep')
    assert.ok(audit.pairs>0 && audit.pairs<audit.spans*(audit.spans-1)/2)
    assert.ok(audit.branchPairs<=3*audit.branches)
    assert.ok(audit.columns>0)
    assert.deepEqual(network,await computeAlgebraicNetwork(raw))
    verifySparse(config,network)
  }
})

test('the sweep keeps its comparison section through columns with no new branches',async()=>{
  const {sparseInput}=await import('../scripts/benchmarks/planar/algebraic-contact-sparse.mjs')
  const x=400000
  const wires=[0,1,2].map(y=>({start:[x,y,0],end:[x+2,y,0],bulge:0}))
  wires.push({start:[x+1,3,0],end:[x+1,4,0],bulge:0})
  const raw=[...sparseInput({kind:'branches',n:160}),...wires]
  const {network,audit,embedding}=await computeAuditedAlgebraicNetwork(raw)
  assert.equal(audit.method,'atom-sweep')
  assert.equal(audit.verticals,1)
  assert.equal(embedding.components,raw.length)
  assert.equal(network.faces.length,161)
})

test('vertical wires pass through the rotated section audit',async()=>{
  const wires=Array.from({length:12},(_,j)=>({start:[0,j*2,0],end:[0,j*2+1,0],bulge:0}))
  const {embedding}=await verified(wires)
  assert.equal(embedding.sections,12)
  assert.equal(embedding.components,12)
  assert.equal(embedding.faces,1)
  await verified([...wires,{...circle,radius:24},{...circle,radius:25}])
})

test('repeated gaps stay attached to their shells across section changes',async()=>{
  const loops=Array.from({length:16},(_,i)=>({...circle,center:[3*i,0,0]}))
  const wires=loops.map(({center:[x]})=>({start:[x-.25,0,0],end:[x+.25,0,0],bulge:0}))
  const {network,embedding}=await verified([...loops,...wires,{...circle,radius:50}])
  assert.equal(embedding.sections,16)
  assert.equal(network.faces.length,18)
  assert.deepEqual(network.faces.map(f=>f.holes.length).sort((a,b)=>a-b),[...Array(17).fill(1),16])
})

test('all-pairs replay distinguishes a secant, tangent and miss one float apart',async()=>{
  for (const [y,uses,points,faces] of [[1-2**-53,7,6,3],[1,5,5,2],[1+2**-52,3,4,2]]) {
    const result=await verified([line(y),circle])
    assert.deepEqual(result.audit,{method:'all-pairs',spans:3,pairs:3,uses})
    assert.equal(result.network.points.length,points)
    assert.equal(result.network.faces.length,faces)
  }
})

test('reversed copies, complementary arcs and a repeated half on a major sweep',async()=>{
  const half={start:[-1,0,0],end:[1,0,0],bulge:-1}
  const major={...circle,startAngle:.5,endAngle:.25}
  const raw=[half,{...half,bulge:1},circle,{...circle,clockwise:true},
    {...circle,startAngle:0,endAngle:Math.PI},major,
    {...circle,clockwise:true,startAngle:.25,endAngle:.5},line(.25)]
  const {audit}=await verified(raw)
  assert.equal(audit.spans,14)
  assert.equal(audit.pairs,91)
  await verified(raw.reverse())
})

test('coincident line intervals, a nested tree and close angular phases',async()=>{
  const t=2**-740
  await verified([circle,line(0),{start:[.75,0,0],end:[-.5,0,0],bulge:0},
    {start:[0,.5,0],end:[0,.75,0],bulge:0},
    {...circle,startAngle:t,endAngle:t+2**-792}])
})

test('the audit counts original expanded spans across the direct and indexed methods',async()=>{
  const all=Array(64).fill(circle)
  const {audit}=await computeAuditedAlgebraicNetwork(all)
  assert.deepEqual(audit,{method:'all-pairs',spans:128,pairs:8128,uses:128})
  for (const input of [[...all,line(0)],Array(129).fill(line(0))]) {
    const {audit:a,network}=await computeAuditedAlgebraicNetwork(input)
    assert.equal(a.method,'indexed-pairs')
    assert.equal(a.spans,129)
    assert.equal(a.pairs+a.separatedPairs+a.equivalentPairs,8256)
    assert.ok(a.equivalentPairs>0)
    assert.deepEqual(network,await computeAlgebraicNetwork(input))
  }
  await assert.rejects(computeAuditedAlgebraicNetwork([{...line(0),end:[-2,0,0]}]),
    err=>err.details?.code==='invalid_input')
})

test('a remote segment cannot promote a tip via its infinite extension in either order',async()=>{
  const t=2**-64
  const arc={...circle,startAngle:t,endAngle:Math.PI/2}
  const far={start:[2,t,0],end:[3,t,0],bulge:0}
  for (const input of [[far,arc],[arc,far]]) {
    const {network}=await verified(input)
    assert.equal(network.angleBounds[0].bits,96)
  }
})

test('a major bulge tangent to a box keeps two bounded faces and one shared vertex',async()=>{
  const cap=[[-4,0,4],[4,0,0]]
  const box=[[8.5,-8.5,0],[9.5,-8.5,0],[9.5,-6.5,0],[8.5,-6.5,0]]
  for (const origin of [0,99000000]) for (const mask of [0,1,2,3]) {
    const input=[cap,box].flatMap((ring,k)=>ring.map(([x,y,b],i)=>{
      const [u,v]=ring[(i+1)%ring.length]
      const a=[x+origin,y-origin,0], z=[u+origin,v-origin,0]
      return (mask>>k)&1 ? {start:z,end:a,bulge:-b} : {start:a,end:z,bulge:b}
    }))
    const {network:g,audit}=await verified(input)
    assert.deepEqual(audit,{method:'all-pairs',spans:6,pairs:15,uses:8})
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[7,8,3])
    assert.deepEqual(g.faces.slice(1).map(f=>g.walks[f.shell].length).sort(),[3,5])
    const degrees=Array(7).fill(0)
    for (const {from,to} of g.edges) { degrees[from]++; degrees[to]++ }
    assert.deepEqual(degrees.sort(),[2,2,2,2,2,2,4])
  }
})

// The cap has center (0,c), c=2(1/k-k), and rightmost x=r=2(k+1/k).
// Intersecting it with x=r-d gives (y-c)^2=d(2r-d). Moving one float
// across r changes the number of contacts from two to one to zero.
test('major arc and box straddle the exact tangent by one representable step',async()=>{
  const step=(x,n)=>{
    const view=new DataView(new ArrayBuffer(8))
    view.setFloat64(0,x)
    view.setBigUint64(0,view.getBigUint64(0)+BigInt(n))
    return view.getFloat64(0)
  }
  for (const k of [2,4,8,16,32,64,128,256,512,1024]) for (const origin of [0,99000000]) {
    const r=2*(k+1/k),c=2*(1/k-k)-origin
    for (const dir of [-1,0,1]) {
      const x=step(origin+r,dir),gap=origin+r-x
      assert.ok(Math.abs(gap)<Math.min(r-4,1/(2*r),1))
      const polygon=[[x,c-1],[x+1,c-1],[x+1,c+1],[x,c+1]]
      const box=polygon.map(([u,v],i)=>({start:[u,v,0],end:[...polygon[(i+1)%4],0],bulge:0}))
      const start=[origin-4,-origin,0],end=[origin+4,-origin,0]
      const {network:g,audit}=await verified([{start,end,bulge:k},{start:end,end:start,bulge:0},...box])
      const contacts=1-dir
      assert.deepEqual([g.points.length,g.edges.length,g.faces.length,audit.uses],
        [6+contacts,6+2*contacts,contacts===2?4:3,6+2*contacts])
      assert.equal(g.faces[0].holes.length,contacts?1:2)
    }
  }
})

test('indexed audit retains touching boxes, opposite uses and arcs of every sweep class',async()=>{
  const minor={start:[-1,0,0],end:[1,0,0],bulge:-.5}
  const reflected={start:minor.end,end:minor.start,bulge:.5}
  const major={...minor,bulge:4}
  const tip={...circle,startAngle:.5,endAngle:.25}
  const back={...tip,clockwise:true,startAngle:.25,endAngle:.5}
  const base=[minor,reflected,major,line(.5),line(-4),line(1),circle,tip,back]
  const padding=Array.from({length:130},(_,i)=>({start:[100+i,3,0],end:[100+i,5,0],bulge:0}))
  for (const input of [base.concat(padding),padding.concat(base).reverse()]) {
    const {audit:a}=await verified(input)
    assert.equal(a.method,'indexed-pairs')
    assert.ok(a.separatedPairs>0 && a.equivalentPairs>0 && a.pairs>0)
    assert.equal(a.pairs+a.separatedPairs+a.equivalentPairs,a.spans*(a.spans-1)/2)
  }
})

test('concentric supports no longer exhaust the explicit pair budget',async()=>{
  const input=Array.from({length:725},(_,i)=>({...circle,radius:i+1}))
  const {audit,network}=await computeAuditedAlgebraicNetwork(input)
  assert.deepEqual(audit,{method:'indexed-pairs',pairs:725,separatedPairs:725*724*2,
    equivalentPairs:0,spans:1450,uses:1450})
  assert.equal(network.faces.length,726)
  const withDiameter=[...input,{start:[-730,0,0],end:[730,0,0],bulge:0}]
  const mixed=await computeAuditedAlgebraicNetwork(withDiameter)
  assert.equal(mixed.audit.pairs,2175)
  assert.equal(mixed.network.faces.length,1451)
})

test('overlapping boxes of distinct parallel lines need no pairwise solutions',async()=>{
  const lines=Array.from({length:1450},(_,i)=>({
    start:[0,i,0],end:[1500,i+1500,0],bulge:0,
  }))
  const {audit}=await computeAuditedAlgebraicNetwork(lines)
  assert.equal(audit.separatedPairs,1450*1449/2)
  assert.equal(audit.pairs,0)
})

test('a concurrent fan reuses its exact cut and keeps collinear overlaps',async()=>{
  const lines=Array.from({length:1450},(_,i)=>({
    start:[-1,-i,0],end:[1,i,0],bulge:0,
  }))
  lines.push({start:[2,2,0],end:[-1,-1,0],bulge:0})
  const {network,audit}=await computeAuditedAlgebraicNetwork(lines)
  assert.equal(network.faces.length,1)
  assert.equal(audit.pairs,2)
  assert.equal(audit.equivalentPairs,1451*1450/2-2)
  assert.equal(audit.uses,2903)
  assert.deepEqual(network,await computeAlgebraicNetwork(lines))
})

test('a rotated interval tree separates oblique lines with slightly different slopes',async()=>{
  const lines=Array.from({length:1450},(_,i)=>({
    start:[0,i,0],end:[1500,i+1500+i*i/2**22,0],bulge:0,
  }))
  const {network,audit}=await computeAuditedAlgebraicNetwork(lines)
  assert.equal(network.faces.length,1)
  assert.equal(audit.pairs,0)
})

test('an outlier does not disable exact replay of the remaining line fan',async()=>{
  // The almost-complete pencil has a common intersection on all
  // but the final line. Its boxes all overlap near the origin.
  const lines=Array.from({length:1450},(_,i)=>({
    start:[-1,-i,0],end:[1,i,0],bulge:0,
  }))
  lines.push({start:[0,0,0],end:[0,1,0],bulge:0})
  lines.push({start:[1,1.25,0],end:[2,2.5+2**-10,0],bulge:0})
  for (const input of [lines,lines.slice().reverse()]) {
    const {network,audit}=await computeAuditedAlgebraicNetwork(input)
    assert.deepEqual(network,await computeAlgebraicNetwork(input))
    assert.ok(audit.pairs<1500)
    assert.equal(audit.equivalentPairs,1451*1450/2-1)
    assert.equal(audit.equivalentPairs+audit.separatedPairs+audit.pairs,1452*1451/2)
  }
})

test('strict nesting of nonconcentric circles is transitive, tangency is not strict',async()=>{
  // Nested nonconcentric circles. Each pair of support boxes overlaps.
  const lines=Array.from({length:725},(_,i)=>({...circle,radius:2*i+1,center:[i%2,0,0]}))
  const {network,audit}=await computeAuditedAlgebraicNetwork(lines)
  assert.equal(network.faces.length,726)
  assert.equal(audit.pairs,725)
  const tangent=lines.slice(0,66)
  tangent[0]={...circle,center:[1,2,0]}
  await verified(tangent)
})

test('ordered angular intervals remain separated on a single circle',async()=>{
  // Spans on one circle have overlapping support bounds even when
  // the occupied intervals are disjoint.
  const lines=Array.from({length:1450},(_,i)=>({...circle,startAngle:i/1024,endAngle:(i+.5)/1024}))
  const {network,audit}=await computeAuditedAlgebraicNetwork(lines)
  assert.equal(audit.pairs,0)
  assert.equal(network.edges.length,1450)
  assert.equal(network.faces.length,1)
  const touching=lines.slice(0,130)
  touching.push({...circle,startAngle:0,endAngle:.125})
  touching.push({...circle,startAngle:-.125,endAngle:0})
  await verified(touching)
})

test('within- and between-class exclusions accumulate for separated collinear pieces',async()=>{
  const input=Array.from({length:130},(_,i)=>({start:[2*i,i%2,0],end:[2*i+1,i%2,0],bulge:0}))
  const {audit}=await verified(input)
  assert.equal(audit.separatedPairs,130*129/2)
  assert.equal(audit.pairs,0)
})
