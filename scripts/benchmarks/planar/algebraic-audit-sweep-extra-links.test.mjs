import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

const inputs=Array.from(mixedAngleCases(311))
const mul=([x,y],[u,v])=>[x*u-y*v,x*v+y*u]
const sub=([x,y],[u,v])=>[x-u,y-v]
const add=([x,y],[u,v])=>[x+u,y+v]
const scale=([x,y],s)=>[x*s,y*s]

// The vertex numbers are ranks in the original exact point order.
// Draw in a local integer frame, independently of the sweep search.
function drawing({edges,points:vertices},id) {
  const points=new Array(vertices.length),bulges=new Array(edges.length),paths=[]
  function edge(a,b,k) {
    const i=edges.findIndex(({from,to})=>from===a && to===b || from===b && to===a)
    assert.ok(i>=0 && bulges[i]===undefined)
    const reverse=edges[i].from!==a
    bulges[i]=(reverse?-k:k)||0
    return 2*i+Number(reverse)
  }

  // Start both circles at the origin. For a crossing the second point
  // on y=0 is (2*cx,0). For external tangency use opposite centers.
  // In sixteenths, rotate each radius by (512+ip)^4 / (512²+p²)².
  function circle(ids,center16,turns) {
    const [cx,cy]=center16.map(BigInt)
    let r=[-cx,-cy]
    const path=[]
    for (const [i,a] of ids.entries()) {
      const xy=add(r,[cx,cy]).map(v=>{
        assert.ok(Number.isSafeInteger(Number(v)))
        return Number(v)/16
      })
      if (points[a]) assert.deepEqual(xy,points[a])
      points[a]=xy
      const p=BigInt(turns[i]),z=[512n,p],w=mul(z,z),d=(512n**2n+p*p)**2n
      r=mul(r,mul(w,w)).map(v=>{
        assert.equal(v%d,0n)
        return v/d
      })
      path.push(edge(a,ids[(i+1)%ids.length],turns[i]/512))
    }
    assert.deepEqual(r,[-cx,-cy])
    paths.push(path)
  }

  // First chord rotates the specified tangent by 2 atan(sign/4).
  // A second chord turns through twice that angle.
  function arm([a,...tips],direction,sign) {
    const z=[15,8*sign],turn=mul(z,z)
    let d=mul(direction,z)
    for (const b of tips) {
      const reach=id===7?2**20:2**27
      const s=2**Math.floor(Math.log2(reach/Math.max(...d.map(Math.abs))))
      points[b]=add(points[a],scale(d,s))
      edge(a,b,sign/4)
      a=b
      d=mul(d,turn)
    }
  }

  function line(a,b,c,d) {
    const step=scale(sub(points[c],points[b]),1/16)
    points[a]=sub(points[b],step)
    points[d]=add(points[c],step)
    edge(a,b,0)
    edge(b,c,0)
    edge(c,d,0)
  }

  if (id===310) {
    circle([2,0,9,11,10,8,7,6,5],[2159076400,2109360825],[64,144,128,64,16,144,128,64,66])
    circle([2,9,15,17,1],[2159076400,4048268250],[128,144,256,256,64])
    line(3,10,15,16)
    // Two separate islands in the five-arc disk above the nine-arc disk.
    for (const [a,b,y,k] of [[14,13,400000000,-1/4],[4,12,440000000,1/2]]) {
      points[a]=[110000000,y]
      points[b]=[150000000,y]
      edge(a,b,k)
    }
  } else {
    const center=[3684750000,11456140625],turns=[16,64,128,66,59,16,64,66,64,128,144]
    if (id===7) {
      circle([24,19,17,16,15,8,5,1,2,14,25],center,turns)
      circle([24,26,21,17,7,10,20],[center[0],601481250],[96,128,144,116,128,144,64])
      line(18,19,21,27)
      arm([2,3],[0,-1],1)
      arm([2,0],[0,1],-1)
      arm([5,6],[0,-1],1)
      arm([5,4,22],[0,1],-1)
      arm([10,12,11],[0,-1],1)
      arm([10,9],[0,1],-1)
      arm([20,13],[1,0],1)
      arm([20,23],[-1,0],-1)
    } else {
      // Clear the odd denominator of the two-arc connectors.
      circle([12,4,2,3,5,16,18,21,20,19,13],scale(center,63),turns)
      circle([12,17,7],scale(center,-25),[256,384,256])
      arm([4,9],[0,1],-1)
      arm([4,0,8],[0,-1],1)
      arm([13,11],[1,0],1)
      arm([13,15,22],[-1,0],-1)
      points[23]=[2**37,0]
      points[29]=[2**37,2**32]
      edge(23,29,0)

      // A link with two equal signed 1/8 bulges has chord factors
      // (63 - 16i*sign)/126 and its conjugate. Continue at both ends
      // along the exact tangent, including the second tip beyond 28.
      function link([a,...left],[b,...right],mid,sign) {
        const d=sub(points[b],points[a]),z=[63,16*sign]
        let [u,v]=d
        while (v) [u,v]=[v,u%v]
        const axis=d.map(x=>x/Math.abs(u))
        if (mid!==null) {
          points[mid]=add(points[a],mul(d.map(x=>x/126),[63,-16*sign]))
          edge(a,mid,sign/8)
          edge(mid,b,sign/8)
        } else edge(a,b,sign/8)
        const [x,y]=mid===null?z:mul(z,z)
        arm([a,...left],mul(axis,[-x,y]),-sign)
        arm([b,...right],mul(axis,[x,y]),sign)
      }
      link([3,10],[5,6],1,1)
      link([16,28,27],[19,25],14,-1)
      link([18,24],[20,26],null,-1)
    }
  }
  return {candidate:{points,bulges},paths}
}

// Exact binary64 chord and bulge arithmetic, including perturbed tips.
function lift(x) {
  assert.ok(Number.isFinite(x))
  let e=1074n
  while (!Number.isInteger(x)) { x*=2; e-- }
  return BigInt(x)<<e
}

function checkRays(id,raw,{edges,walks},{points,bulges},labels) {
  const q=lift(1)
  const coords=points.map(p=>p.map(lift)),rays=[],fans=points.map(()=>[])
  const at=h=>edges[h>>1][h%2?'to':'from']
  for (const [i,{uses}] of edges.entries()) for (const {source,reverse} of uses) {
    const row=raw[source]
    const turn=Array.isArray(row)?Math.sign(row[2]):row.clockwise?-1:1
    assert.equal(Math.sign(bulges[i]),(reverse?-turn:turn)||0)
  }
  for (let h=0;h<edges.length*2;h++) {
    const p=lift(bulges[h>>1])*(h%2?-1n:1n)
    rays[h]=mul(sub(coords[at(h^1)],coords[at(h)]),[q*q-p*p,-2n*p*q])
    fans[at(h)].push(h)
  }
  // A shared source gives opposite rays. Only the external touch at
  // vertex 12 has parallel rays from distinct sources. The rays toward
  // 17 and 13 agree there, as do those toward 7 and 4.
  for (const fan of fans) for (const h of fan) for (const j of fan) if (h<j) {
    const [x,y]=rays[h],[u,v]=rays[j]
    const touch=id===127 && at(h)===12
    const through=edges[h>>1].uses.some(a=>edges[j>>1].uses.some(b=>a.source===b.source))
    const parallel=touch || through
    assert.equal(x*v===y*u,parallel,'changed tangent axis')
    assert.equal(Math.abs(labels[h])===Math.abs(labels[j]),parallel)
    if (parallel) {
      const forward=t=>[17,13].includes(at(t^1))
      const agree=touch && forward(h)===forward(j)
      assert.equal(x*u+y*v>0n,agree)
      assert.equal(labels[h]===labels[j],agree)
    }
  }
  // All degree-four vertices are transverse crossings except the
  // external tangency at 12 in case 127, where every ray is parallel.
  for (const walk of walks) for (const [i,h] of walk.entries()) {
    const j=walk.at(i-1)^1
    assert.equal(at(h),at(j))
    const [x,y]=rays[h],[u,v]=rays[j]
    assert.ok(x*v>=y*u)
  }
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return a.startAngle===undefined?b:{...b,startAngle:a.endAngle,endAngle:a.startAngle}
}

for (const [id,sizes,vertices,edges,walks,faces,components] of [
  [7,[11,7],28,31,5,5,1],
  [127,[11,3],30,33,7,6,2],
  [310,[9,5],18,19,7,5,3]
]) for (const reverse of [false,true]) test(`mixed angle ${id} extra links${reverse?' (reversed)':''}`,async()=>{
  const rows=inputs[id].raw,raw=reverse?rows.toReversed().map(flip):rows
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const proof=auditSweep(raw,graph)
  const {base,labels}=proof
  const {upper}=verifyRecoveryBase(raw,graph,auditNetwork(raw,graph),base)
  const topology={vertices,edges,halfEdges:edges*2,walks,faces,components}
  const {candidate,paths}=drawing(graph,id)
  function replay(image,path=paths[0]) {
    const drift=recoveryDrift(graph,base,image,upper)
    const result={status:'constructed',size:path.length,topology,drift}
    const witness={base,labels,path,bound:null,candidate:image,result}
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(witness))),witness)
  }
  assert.deepEqual(paths.map(p=>p.length),sizes)
  const check=image=>checkRays(id,raw,graph,image,labels)
  check(candidate)
  for (const path of paths) replay(candidate,path)
  if (proof.candidate) {
    assert.deepEqual(proof.result.topology,topology)
    check(proof.candidate)
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
  }

  // Disrupt only the extra connection. Both original ring shapes and
  // the embedding survive. Recompute drift before each negative replay.
  const damaged=structuredClone(candidate)
  const {points,bulges}=damaged
  if (id===127) {
    const i=graph.edges.findIndex(e=>e.from===18 && e.to===20 || e.from===20 && e.to===18)
    assert.equal(Math.abs(bulges[i]),1/8)
    bulges[i]*=1+Number.EPSILON
  } else {
    const tip=points[id===7?18:3]
    const value=Float64Array.of(tip[1])
    new BigUint64Array(value.buffer)[0]++
    tip[1]=value[0]
  }
  assert.deepEqual(auditRoundedEmbedding(graph,damaged).topology,topology)
  assert.throws(()=>check(damaged),/changed tangent axis/)
  assert.throws(()=>replay(damaged),/tangent label mismatch after/)

  // Keep every local tangent class and cyclic order. Only an embedding
  // check can detect the extra intersection or displaced component.
  const moved=structuredClone(candidate),p=moved.points
  if (id===7) {
    // Prolong the straight arm past the far side of the seven-arc disk.
    p[18]=add(p[19],scale(sub(p[19],p[21]),4))
  } else if (id===127) {
    // Pierce the clockwise link at its midpoint with the detached line.
    // The signed sagitta is -1/16 of the chord length.
    const [dx,dy]=sub(p[20],p[18])
    const mid=add(scale(add(p[18],p[20]),1/2),scale([-dy,dx],1/16))
    const offset=scale([-dy,dx],1/128)
    p[23]=sub(mid,offset)
    p[29]=add(mid,offset)
  } else {
    // Translate one island past both disks, leaving the other inside.
    for (const v of [4,12]) p[v][1]+=2**30
  }
  check(moved)
  assert.throws(()=>replay(moved),id===310?/incorrect face ownership/:/rounded non-vertex contact/)
})
