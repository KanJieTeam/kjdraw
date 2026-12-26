import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {projectedLabels} from './algebraic-audit-tangent-labels.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {failure} from './algebraic-audit-recovery-search.mjs'
import {closureImages} from './algebraic-audit-sweep-forest.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// Exact vertex ranks. Orient every curved strand CCW, including the two
// distinct arcs between 17 and 19 in 408. At a touch the two indicated
// strands have opposite forward tangents. Strand zero is the rim.
const cases=[
  {id:295,vertices:21,faces:[[0,26],[3],[3],[4],[6],[8]],limit:2**20,
    rim:[7,9,18,15,14],touch:[14,0,3],
    arcs:[[11,8,6,3,1,2,4,9,12,14,13],[10,12,15,19],[16,6,5,14,20,17]],
    lines:[[0,4,7]]},
  {id:338,vertices:30,faces:[[0,2,43],[3],[3],[4],[4],[7]],limit:2**35,
    rim:[5,6,8,22,20,17,9],
    arcs:[[4,10,22],[15,19,21,18,16,11,0,1],[12,10,7,11,13,14,19,29,27]],
    lines:[[3,13,16,24,25],[2,14,18,24,26],[23,28]]},
  {id:408,vertices:28,faces:[[0,42],[2],[4],[5],[9]],limit:2**16,
    rim:[2,4,6,8,11,15,14,13,12,10,5],touch:[20,1,2],
    arcs:[[1,0,9,20,21,23,16],[25,20,18,27,26],[19,17,9,7],[22,3,5,6,17,19,21,24]],
    lines:[]}
]
const inputs=Array.from(mixedAngleCases(409))
function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return a.startAngle===undefined?b:{...b,startAngle:a.endAngle,endAngle:a.startAngle}
}

// Lift binary64 to integer multiples of the least subnormal before any
// subtraction, in particular for the translated and almost coincident tips.
const q=1n<<1074n
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}
const sub=([x,y],[u,v])=>[x-u,y-v]
const abs=x=>x<0n?-x:x
const max=(a,b)=>a>b?a:b
const length=([x,y])=>abs(x)+abs(y)

function inspect({rim,arcs,lines,touch},{edges},{candidate,labels,path}) {
  const xy=candidate.points.map(p=>p.map(units))
  assert.equal(new Set(xy.map(p=>p.join())).size,xy.length)
  const fans=xy.map(()=>[]),used=new Set()
  const at=h=>edges[h>>1][h%2?'to':'from']
  const turn=h=>(h%2?-1n:1n)*units(candidate.bulges[h>>1])
  function ray(h,strand,sense) {
    const v=at(h),[x,y]=sub(xy[at(h^1)],xy[v])
    const p=turn(h),c=q*q-p*p,s=2n*p*q
    if (touch && v===touch[0] && strand===touch[2]) {
      strand=touch[1]
      sense=-sense
    }
    fans[v].push({h,strand,sense,u:c*x+s*y,v:c*y-s*x})
  }
  const routes=[[...rim,rim[0]],...arcs,...lines].map((row,strand)=>
    row.slice(1).map((b,i)=>{
      const a=row[i],matches=[]
      for (const j of edges.keys()) {
        const h=2*j+Number(edges[j].to===a)
        if (at(h)===a && at(h^1)===b && (strand<=arcs.length?turn(h)>0n:turn(h)===0n))
          matches.push(h)
      }
      assert.equal(matches.length,1,`strand ${strand} at ${a}->${b}`)
      const [h]=matches
      assert.ok(!used.has(h>>1))
      used.add(h>>1)
      ray(h,strand,1)
      ray(h^1,strand,-1)
      return h
    }))
  assert.equal(used.size,edges.length)
  const start=path.indexOf(routes[0][0])
  assert.deepEqual(path.slice(start).concat(path.slice(0,start)),routes[0])
  for (const fan of fans) for (const a of fan) for (const b of fan) if (a.h<b.h) {
    const parallel=a.strand===b.strand
    assert.equal(a.u*b.v===a.v*b.u,parallel,'strand tangency')
    assert.equal(Math.abs(labels[a.h])===Math.abs(labels[b.h]),parallel)
    if (parallel) {
      const sign=a.sense*b.sense
      assert.ok((a.u*b.u+a.v*b.v)*BigInt(sign)>0n)
      assert.equal(labels[a.h],sign*labels[b.h])
    }
  }
  return routes
}

// For minor arcs, half the sum of the absolute sum and difference
// of the shifts is the larger absolute shift on each axis. Major arcs
// add the excess over a unit bulge times half the chord change.
// Compare both orders of moving the chord and changing the bulge.
const ticks=({mantissa,exponent})=>BigInt(mantissa)<<BigInt(2149+exponent)
function dyadic(n) {
  assert.ok(n>0n)
  const low=n & -n
  return {mantissa:String(n/low),exponent:low.toString(2).length-2150}
}
function drift({edges},base,candidate,prior) {
  const before=base.points.map(p=>p.map(units)),after=candidate.points.map(p=>p.map(units))
  let peak=0n
  for (const [i,{from:a,to:b}] of edges.entries()) {
    const u=sub(after[a],before[a]),v=sub(after[b],before[b])
    const k=units(base.bulges[i]),t=units(candidate.bulges[i])
    if (!k && !t) {
      peak=max(peak,2n*q*max(length(u),length(v)))
      continue
    }
    const shift=max(abs(u[0]),abs(v[0]))+max(abs(u[1]),abs(v[1]))
    const cost=(points,bulge)=>max(0n,abs(bulge)-q)*length(sub(v,u))+
      abs(t-k)*length(sub(points[a],points[b]))
    const left=cost(before,t),right=cost(after,k)
    peak=max(peak,2n*q*shift+(left<right?left:right))
  }
  return {extra:dyadic(peak),upper:dyadic(peak+ticks(prior))}
}

// Check the generator independently of which candidate the selector fits.
function witness(graph,{base,labels},rim) {
  const turns=base.bulges.map(Math.sign)
  for (const image of closureImages(graph,base,turns,labels,[rim])) {
    if (projectedLabels(graph,image).some((l,i)=>l!==labels[i])) continue
    try { auditRoundedEmbedding(graph,image) } catch (error) {
      failure(error)
      continue
    }
    return image
  }
  assert.fail('missing embedded closure')
}

for (const fixture of cases) for (const reverse of [false,true]) {
  const {id,rim,vertices,faces,limit}=fixture
  test(`mixed angle ${id} simultaneous closure (${reverse?'reversed':'forward'})`,async()=>{
    const {id:name,raw:rows}=inputs[id]
    assert.equal(name,'angle/random/'+id)
    const raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const proof=auditSweep(raw,graph)
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    assert.equal(proof.result.status,'constructed')
    assert.equal(proof.result.size,rim.length)
    const length=i=>graph.walks[i].length
    assert.deepEqual(graph.faces.map(({shell,holes})=>[
      shell===null?0:length(shell),...holes.map(length).sort((a,b)=>a-b)
    ]).sort((a,b)=>a[0]-b[0]),faces)
    const halfEdges=faces.flat().reduce((s,n)=>s+n),components=faces[0].length-1
    assert.deepEqual(proof.result.topology,{vertices,edges:halfEdges/2,halfEdges,
      walks:components+faces.length-1,faces:faces.length,components})
    const routes=inspect(fixture,graph,proof)
    const prior=verifyRecoveryBase(raw,graph,auditNetwork(raw,graph),proof.base).upper
    const certificate=candidate=>({...proof,candidate,result:{...proof.result,
      drift:drift(graph,proof.base,candidate,prior)}})
    assert.deepEqual(certificate(proof.candidate),proof)
    assert.ok(ticks(proof.result.drift.upper)<2n*q*q*BigInt(limit))
    assert.deepEqual(replay(proof),proof)
    const back={...proof,path:proof.path.toReversed().map(h=>h^1)}
    assert.deepEqual(replay(back),back)

    const image=witness(graph,proof,routes[0])
    // 338 has a small absolute input extent. A power-of-two similarity
    // about zero preserves even the separate exterior line exactly.
    if (id===338) {
      const scale=2**Math.ceil(Math.log2(Math.max(...image.points.flat().map(Math.abs))))
      image.points=image.points.map(p=>p.map(x=>x/scale))
    }
    const other=certificate(image)
    inspect(fixture,graph,other)
    assert.deepEqual(replay(other),other)
    if (id===338) assert.ok(ticks(other.result.drift.upper)<32n*2n*q*q)

    // Perturb the rim and one crossing strand separately, by one ULP.
    const [v,,strand]=fixture.touch??[11,0,3]
    const crossing=routes[strand][fixture.arcs[strand-1].indexOf(v)]
    for (const h of [routes[0][0],crossing]) {
      const image=structuredClone(proof.candidate),i=h>>1
      const value=Float64Array.of(image.bulges[i])
      new BigUint64Array(value.buffer)[0]++
      image.bulges[i]=value[0]
      const bent=certificate(image)
      assert.throws(()=>inspect(fixture,graph,bent),/strand tangency/)
      assert.throws(()=>replay(bent),/tangent label mismatch after/)
    }
    const short=structuredClone(proof)
    short.result.drift.upper=short.result.drift.extra
    assert.throws(()=>replay(short),/sweep evidence mismatch/)
  })
}
