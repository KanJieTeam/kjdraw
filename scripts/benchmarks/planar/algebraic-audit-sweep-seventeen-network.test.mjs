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
import {refineDrift,replayDrift} from './algebraic-audit-sweep-refine.mjs'
import {fitForest} from './algebraic-audit-sweep-fit.mjs'
import {bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'

const {raw:rows}=Array.from(mixedAngleCases(140)).find(row=>row.id==='angle/random/139')
const topology={vertices:36,edges:44,halfEdges:88,walks:10,faces:10,components:1}

// A separate feasibility witness using the compact seventeen-arc template
// rotated by thirteen spans. Its chord multipliers have been changed to
// close every other path. Rows contain exact vertex ranks, 2048*bulges,
// positive integer multipliers, anchor index and primitive anchor chord.
const paths=[
  [[25,19,17,14,10,8,1,2,3,7,11,20,26,28,29,31,30,25],
   [146,264,256,172,121,256,64,256,264,236,64,264,256,64,236,264,48],
   [22598664,649264509,4672008,19824489,11347035,32947582,8723105,7266161,541045456,3852095092,528907580,8194534025,60593077,301619564,290782801110,155651700,2769219915],
   14,[-2560,2257]],
  [[14,16,23,32],
   [0,0,0],
   [214575965693688,1360747949918487,17592186044416],
   0,[0,1]],
  [[35,15,16,17,18,30,33],
   [264,256,384,256,384,128],
   [2048,26214400,127231453056,787511102372352,2093690203392,262144],
   3,[1,0]],
  [[0,3,4],
   [128,128],
   [68719476736,68719476736],
   0,[32,255]],
  [[9,10,18,19,23,22],
   [128,384,464,384,128],
   [131072,722664015039,604256843971611,725412117852,131072],
   2,[0,1]],
  [[5,7,13,8,6],
   [128,256,256,128],
   [16777216,29148541123015,13105561323977,16777216],
   1,[-63,16]],
  [[12,20,26,27,24],
   [128,512,512,128],
   [16777216,8194534025,9966189,128],
   1,[23648,88889]],
  [[21,27,29,34],
   [0,0,0],
   [17592186044416,162521099102700,17592186044416],
   0,[0,1]]
]

function product([x,y],[u,v]) {
  const X=x*u-y*v,Y=x*v+y*u
  let a=X<0n?-X:X,b=Y<0n?-Y:Y
  while (b) [a,b]=[b,a%b]
  assert.ok(a)
  return [X/a,Y/a]
}

function build(graph,base,local) {
  const points=[],bulges=[],walks=[]
  points[25]=[3944574691416n,1054479729061414n]
  for (const [ids,p,w,anchor,dir] of paths) {
    const directions=[]
    directions[anchor]=dir.map(BigInt)
    const turn=(j,s)=>{
      const z=[2048n,BigInt(s*p[j])]
      return product(z,z)
    }
    for (const s of [1,-1]) {
      for (let j=anchor+s;j>=0 && j<w.length;j+=s)
        directions[j]=product(product(directions[j-s],turn(j-s,s)),turn(j,s))
    }
    const origin=ids.findIndex(v=>points[v])
    assert.ok(origin>=0)
    for (const s of [1,-1]) {
      for (let j=origin;j+s>=0 && j+s<ids.length;j+=s) {
        const t=Math.min(j,j+s),v=ids[j+s]
        const end=points[ids[j]].map((x,i)=>x+BigInt(s*w[t])*directions[t][i])
        if (points[v]) assert.deepEqual(points[v],end)
        points[v]=end
      }
    }
    const walk=[]
    for (const [i,a] of ids.slice(0,-1).entries()) {
      const b=ids[i+1]
      const matches=graph.edges.flatMap(({from,to},j)=>{
        if (bulges[j]!==undefined) return []
        if (from===a && to===b) return [2*j]
        if (from===b && to===a) return [2*j+1]
        return []
      })
      // Two positive arcs share 20 -> 26. The rim uses the shallower.
      matches.sort((l,r)=>Math.abs(base.bulges[l>>1])-Math.abs(base.bulges[r>>1]))
      assert.equal(matches.length,a===20 && b===26 && !walks.length?2:1)
      const [h]=matches
      bulges[h>>1]=(h%2?-p[i]:p[i])/2048 || 0
      walk.push(h)
    }
    walks.push(walk)
  }
  assert.equal(Object.keys(points).length,topology.vertices)
  assert.equal(Object.keys(bulges).length,topology.edges)
  // Multiplication by 1-2i preserves orientation. Translate by
  // (33/8,1/4) in the local coordinate system only.
  const grid=local?points.map(([x,y])=>[x+2n*y+(33n<<47n),y-2n*x+(1n<<48n)]):points
  const image=grid.map(pair=>pair.map(x=>{
    const y=Number(x)*2**-50
    assert.equal(BigInt(y*2**50),x)
    return y
  }))
  return {candidate:{points:image,bulges},walks}
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2]||0,a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}

function shift(c,sign) {
  const dx=sign*2**27,dy=sign*2**23
  if (Array.isArray(c)) return [c[0]+dx,c[1]+dy,c[2],c[3]+dx,c[4]+dy]
  const [x,y,z]=c.center
  return {...c,center:[x+dx,y+dy,z]}
}

for (const local of [false,true]) for (const reverse of [false,true])
test(`angle/random/139 seventeen-arc rim, local ${local}, reversed ${reverse}`,async()=>{
  const input=local?rows.map(c=>shift(c,-1)):rows
  if (local) assert.deepEqual(input.map(c=>shift(c,1)),rows)
  const raw=reverse?input.toReversed().map(flip):input
  const graph=await computeAlgebraicNetwork(raw.map(c=>Array.isArray(c)?
    {start:[c[0],c[1],0],bulge:c[2],end:[c[3],c[4],0]}:structuredClone(c)))
  const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
  const labels=originalLabels(raw,graph,network)
  const {upper}=verifyRecoveryBase(raw,graph,network,base)
  const {candidate,walks}=build(graph,base,local)
  const replay=(image,path=walks[0])=>{
    const drift=recoveryDrift(graph,base,image,upper)
    const result={status:'constructed',size:17,topology,drift}
    const proof={base,labels,path,bound:null,candidate:image,result}
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
    return drift
  }
  const drift=replay(candidate)
  const band=refineDrift(graph,base,candidate,drift.extra)
  assert.deepEqual(replayDrift(graph,base,candidate,JSON.parse(JSON.stringify(band))),band)
  const fitted=local?candidate:fitForest(graph,base,candidate,true)
  const result={status:'constructed',size:17,topology,drift:replay(fitted)}
  const proof={base,labels,path:walks[0],bound:null,candidate:fitted,result}
  const trace=bracketHausdorff(raw,graph,proof)
  assert.deepEqual(replayHausdorff(raw,graph,proof,JSON.parse(JSON.stringify(trace))),trace)
  const [lo,hi]=local?[4n,5n]:[49_710_678n,49_710_727n]
  const d=result.drift.upper
  assert.ok(BigInt(d.mantissa)<((local?6n:64_000_000n)<<BigInt(-d.exponent)))
  assert.ok(BigInt(trace.lower.mantissa)>(lo<<BigInt(-trace.lower.exponent)))
  assert.ok(BigInt(trace.upper.mantissa)<(hi<<BigInt(-trace.upper.exponent)))
  // Both arcs have the same directed ends, so this switch preserves
  // all path vertex ids. Tangent class continuity must detect it.
  const rim=walks[0],other=walks[6][1]
  assert.throws(()=>replay(candidate,rim.with(11,other)),/broken smooth cycle/)
  for (const h of [rim[11],other,walks[2][0]]) {
    const bad=structuredClone(candidate),v=Float64Array.of(bad.bulges[h>>1])
    new BigUint64Array(v.buffer)[0]++
    bad.bulges[h>>1]=v[0]
    assert.throws(()=>replay(bad),/tangent label mismatch after/)
  }
})
