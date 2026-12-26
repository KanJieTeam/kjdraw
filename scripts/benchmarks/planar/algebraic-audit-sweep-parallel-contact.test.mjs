// Synthetic angle/random/108. A simultaneous integer solution to the walk
// closure equations, including both tangencies. No SDK geometry predicates.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {baseline} from './algebraic-audit-recovery.mjs'
import {originalLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'
import {bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'
import {parallelContact as strands} from './algebraic-audit-sweep-specimens.mjs'

const topology={vertices:38,edges:51,halfEdges:102,walks:15,faces:15,components:1}

const mul=([x,y],[u,v])=>[x*u-y*v,x*v+y*u]
const dot=([x,y],[u,v])=>x*u+y*v
const det=([x,y],[u,v])=>x*v-y*u
const abs=x=>x<0n?-x:x
function primitive([x,y]) {
  let a=abs(x),b=abs(y)
  while (b) [a,b]=[b,a%b]
  assert.ok(a>0n)
  return [x/a,y/a]
}

// A chord makes angle 2 atan(p/512) with its starting tangent.
// At a smooth join the two half turns add.
function turn(p) {
  const z=[512n,BigInt(p)]
  return mul(z,z)
}

function build({points,edges},base) {
  const links=points.map(()=>[]),bulges=[],paths=[]
  for (const [ids,p,start,weights] of strands) {
    assert.equal(ids.length,p.length+1)
    assert.equal(p.length,weights.length)
    let dir=start.map(BigInt)
    const path=[]
    for (const [i,k] of p.entries()) {
      if (i) dir=primitive(mul(mul(dir,turn(p[i-1])),turn(k)))
      const a=ids[i],b=ids[i+1]
      const matches=edges.flatMap(({from,to},j)=>{
        if (Boolean(base.bulges[j])!==Boolean(k)) return []
        return from===a && to===b?[2*j]:from===b && to===a?[2*j+1]:[]
      })
      assert.equal(matches.length,1)
      const [h]=matches
      assert.equal(bulges[h>>1],undefined)
      bulges[h>>1]=(h%2?-k:k)/512 || 0
      path.push(h)
      assert.ok(Number.isSafeInteger(weights[i]) && weights[i]>0)
      const step=dir.map(x=>x*BigInt(weights[i]))
      links[a].push([b,step])
      links[b].push([a,step.map(x=>-x)])
    }
    paths.push(path)
  }
  assert.equal(Object.keys(bulges).length,topology.edges)

  // Enforce closure on every revisit, including the two ways to reach 23.
  const grid=[],seen=new Set([11])
  grid[11]=[0n,0n]
  for (const a of seen) for (const [b,d] of links[a]) {
    const end=grid[a].map((x,i)=>x+d[i])
    if (seen.has(b)) assert.deepEqual(grid[b],end)
    else {
      grid[b]=end
      seen.add(b)
    }
  }
  assert.equal(seen.size,topology.vertices)
  assert.equal(Math.max(...grid.flat().map(x=>abs(x).toString(2).length)),45)
  const image=grid.map(pair=>pair.map(x=>{
    const y=Number(x)*2**-42
    assert.equal(BigInt(y*2**42),x)
    return y
  }))
  return {candidate:{points:image,bulges},paths,grid}
}

// Recompute signed ray classes directly from the integer endpoints.
// At 23, compare curvature magnitudes by squaring 4|k|/((1+k²)|chord|).
function contacts({edges},grid,bulges,labels) {
  const fans=grid.map(()=>[])
  for (const [i,{from,to}] of edges.entries()) for (const s of [1,-1]) {
    const [a,b]=s===1?[from,to]:[to,from]
    const d=grid[b].map((x,j)=>x-grid[a][j])
    const p=BigInt(s*bulges[i]*512)
    const ray=mul(d,turn(-p))
    fans[a].push({h:2*i+Number(s<0),b,ray,p,den:(512n**2n+p*p)**2n*dot(d,d)})
  }
  for (const fan of fans) for (const {h,ray} of fan) {
    const ref=fan.find(t=>det(ray,t.ray)===0n)
    assert.equal(labels[h],(ref.h+1)*(dot(ray,ref.ray)>0n?1:-1))
  }
  function sameRay(v,a,b) {
    const [x,y]=[a,b].map(w=>fans[v].find(t=>t.b===w))
    assert.equal(det(x.ray,y.ray),0n)
    assert.ok(dot(x.ray,y.ray)>0n)
    assert.ok(x.p*x.p*y.den>y.p*y.p*x.den)
    return [x.p,y.p]
  }
  const [arc,line]=sameRay(11,10,9)
  assert.ok(arc<0n && line===0n)
  assert.ok(sameRay(23,20,22).every(k=>k>0n))
  assert.ok(sameRay(23,18,19).every(k=>k<0n))
}

test('angle/random/108 replays both rings with simultaneous contacts at 11 and 23',async()=>{
  const {raw}=Array.from(mixedAngleCases(109)).find(c=>c.id==='angle/random/108')
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
  const labels=originalLabels(raw,graph,network)
  assert.equal(labels.length,topology.halfEdges)
  const {upper}=verifyRecoveryBase(raw,graph,network,base)
  const {candidate,paths,grid}=build(graph,base)
  contacts(graph,grid,candidate.bulges,labels)
  const drift=recoveryDrift(graph,base,candidate,upper)
  const replay=proof=>replaySweep(raw,graph,JSON.parse(JSON.stringify(proof)))
  const [eleven,seven,inner]=paths
  // Scale both axes by 1/8, then translate on two binary grids.
  // Reconstruct the numerator of every shifted coordinate exactly.
  const offset=[5031956468792486n,5681950724425159n]
  const points=grid.map(p=>p.map((x,i)=>{
    const n=offset[i]+(x<<BigInt(3+i))
    assert.equal(BigInt(Number(n)),n)
    return Number(n)*2**(-48-i)
  }))
  const fitted={points,bulges:candidate.bulges}
  for (const image of [candidate,fitted]) {
    const cost=recoveryDrift(graph,base,image,upper)
    for (const path of [eleven,seven]) {
      const result={status:'constructed',size:path.length,topology,drift:cost}
      const proof={base,labels,path,bound:null,candidate:image,result}
      assert.deepEqual(replay(proof),proof)
      if (image===fitted && path===eleven) {
        const {mantissa,exponent}=cost.upper
        assert.ok(BigInt(mantissa)<(6n<<BigInt(-exponent)))
        const interval=bracketHausdorff(raw,graph,proof)
        const saved=JSON.parse(JSON.stringify(interval))
        assert.deepEqual(replayHausdorff(raw,graph,proof,saved),interval)
        const {upper:hi}=interval
        assert.ok(10n*BigInt(hi.mantissa)<(51n<<BigInt(-hi.exponent)))
      }
    }
  }

  // Extend the terminal arc 23 -> 18 along its chord. All signed rays
  // survive, but the arc now crosses the line beyond 19.
  const crossed=structuredClone(candidate)
  crossed.points[18]=grid[18].map((x,j)=>{
    const u=grid[23][j]+16n*(x-grid[23][j])
    assert.ok(Number.isSafeInteger(Number(u)))
    return Number(u)*2**-42
  })
  const result={status:'constructed',size:11,topology,drift}
  const damaged=image=>replay({base,labels,path:eleven,bound:null,candidate:image,result})
  assert.throws(()=>damaged(crossed),/rounded non-vertex contact/)

  // Perturb one incident bulge at each contact, keeping all vertices fixed.
  for (const h of [inner[0],inner.at(-1)]) {
    const bad=structuredClone(candidate),i=h>>1
    const value=Float64Array.of(bad.bulges[i])
    new BigUint64Array(value.buffer)[0]++
    bad.bulges[i]=value[0]
    assert.throws(()=>damaged(bad),/tangent label mismatch after/)
  }
})
