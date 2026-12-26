import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {baseline} from './algebraic-audit-recovery.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'
import {bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'
import {crossing as strands} from './algebraic-audit-sweep-specimens.mjs'

const id='angle/random/237'
const {raw:rows}=Array.from(mixedAngleCases(238)).find(c=>c.id===id)
const topology={vertices:39,edges:49,halfEdges:98,walks:12,faces:12,components:1}

function product([x,y],[u,v]) {
  const X=x*u-y*v,Y=x*v+y*u
  let a=X<0n?-X:X,b=Y<0n?-Y:Y
  while (b) [a,b]=[b,a%b]
  assert.ok(a)
  return [X/a,Y/a]
}

function construct({edges},local) {
  const half=new Map()
  for (const [i,{from,to}] of edges.entries()) {
    half.set(from+','+to,2*i)
    half.set(to+','+from,2*i+1)
  }
  assert.equal(half.size,topology.halfEdges)
  const points=[],bulges=[]
  points[29]=[0n,0n]
  const routes=strands.map(([ids,p,w,a,anchor])=>{
    assert.equal(p.length,ids.length-1)
    assert.equal(w.length,p.length)
    // For z = 2048 + ip the two tangent rays along a chord d are
    // d*conj(z)^2 and d*z^2. Use conjugates to step backwards.
    const d=[]
    d[a]=anchor.map(BigInt)
    for (const step of [-1,1]) {
      const z=i=>[2048n,BigInt(step*p[i])]
      for (let i=a+step;i>=0 && i<p.length;i+=step) {
        const r=product(z(i-step),z(i))
        d[i]=product(d[i-step],product(r,r))
      }
    }
    const origin=ids.findIndex(v=>points[v])
    assert.ok(origin>=0)
    for (const s of [-1,1]) {
      for (let j=origin;j+s>=0 && j+s<ids.length;j+=s) {
        const i=Math.min(j,j+s),v=ids[j+s]
        assert.ok(Number.isSafeInteger(w[i]) && w[i]>0)
        const q=points[ids[j]].map((x,b)=>x+BigInt(s*w[i])*d[i][b])
        if (points[v]) assert.deepEqual(points[v],q)
        points[v]=q
      }
    }
    return ids.slice(1).map((v,i)=>{
      const h=half.get(ids[i]+','+v)
      assert.ok(Number.isInteger(h))
      assert.equal(bulges[h>>1],undefined)
      bulges[h>>1]=(h%2?-p[i]:p[i])/2048 || 0
      return h
    })
  })
  assert.equal(bulges.filter(Number.isFinite).length,topology.edges)
  assert.equal(points.filter(Boolean).length,topology.vertices)
  // The two placements use exactly the same chord multiples. In the
  // local frame only the candidate shrinks by 1/16. The reference
  // geometry keeps its original units in both frames.
  const scale=local?2**37:2**33
  const shift=local?[709336640127n,-2848140560n]:[-204883216512n,126341359439n]
  const origin=local?[0,0]:world
  const image=points.map(p=>p.map((x,i)=>{
    const ticks=x+shift[i]
    assert.ok(Number.isSafeInteger(Number(ticks)))
    if (!local && !i) assert.equal(ticks%128n,0n)
    const value=origin[i]+Number(ticks)/scale
    assert.equal(BigInt((value-origin[i])*scale),ticks)
    return value
  }))
  // A world placement within eight units would have every x in
  // (2^26,2^28), hence on the 2^-26 grid. The span rules out the
  // current scale and larger ones. An odd gap forbids any further
  // power-of-two shrink of this fixed drawing, even with translation.
  if (local) {
    assert.ok(image.some(([x])=>world[0]+x-world[0]!==x))
  } else {
    const gap=(image[38][0]-image[29][0])*2**26
    assert.equal(gap%2,1)
    assert.ok(image[38][0]-image[6][0]>170)
  }
  // Reconstruct classes from the strands. Their outward rays alternate
  // in sign, with the least half-edge as positive representative. At 8
  // the two externally tangent curves share a single class of four rays.
  // At 13 and 29 the two rings keep distinct tangent classes.
  const labels=Array.from({length:topology.halfEdges},(_,h)=>h+1)
  function label(...fan) {
    const first=Math.min(...fan),positive=fan.indexOf(first)%2
    for (const [i,h] of fan.entries())
      labels[h]=(first+1)*(i%2===positive?1:-1)
  }
  for (const [j,route] of routes.entries()) {
    const ids=strands[j][0]
    for (const [i,h] of route.entries()) {
      if (ids[i]===8 || (!i && ids[0]!==ids.at(-1))) continue
      label(h,route.at(i-1)^1)
    }
  }
  label(...[13,4,9,1].map(v=>half.get('8,'+v)))
  assert.equal(new Set(labels.map(Math.abs)).size,53)
  return {candidate:{points:image,bulges},labels,routes}
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2]||0,a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}

const world=[2**27,-1_000_000]
function translate(c,sign) {
  const [dx,dy]=world.map(x=>sign*x)
  if (Array.isArray(c)) return [c[0]+dx,c[1]+dy,c[2],c[3]+dx,c[4]+dy]
  const [x,y,z]=c.center
  return {...c,center:[x+dx,y+dy,z]}
}

for (const local of [false,true]) for (const reverse of [false,true]) {
  const frame=local?'translated input':'original input'
  test(`${id} crossing 17- and 7-arc rings, ${frame}, reversed ${reverse}`,async()=>{
    const input=local?rows.map(c=>translate(c,-1)):rows
    if (local) assert.deepEqual(input.map(c=>translate(c,1)),rows)
    const raw=reverse?input.toReversed().map(flip):input
    const graph=await computeAlgebraicNetwork(raw.map(c=>Array.isArray(c)?
      {start:[c[0],c[1],0],bulge:c[2],end:[c[3],c[4],0]}:structuredClone(c)))
    const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
    const {upper}=verifyRecoveryBase(raw,graph,network,base)
    const {candidate,labels,routes}=construct(graph,local)
    const [rim,seven]=routes
    const drift=recoveryDrift(graph,base,candidate,upper)
    const replay=proof=>replaySweep(raw,graph,JSON.parse(JSON.stringify(proof)))
    function certify(path,size) {
      const result={status:'constructed',size,topology,drift}
      const proof={base,labels,path,bound:null,candidate,result}
      assert.deepEqual(replay(proof),proof)
      return proof
    }
    const proof=certify(rim,17)
    certify(seven,7)
    const {mantissa,exponent}=drift.upper
    const limit=local?8n:207n
    assert.ok(BigInt(mantissa)<(limit<<BigInt(-exponent)))
    const band=bracketHausdorff(raw,graph,proof)
    assert.deepEqual(replayHausdorff(raw,graph,proof,JSON.parse(JSON.stringify(band))),band)
    const [lo,hi]=local?[4n,6n]:[170n,176n]
    assert.ok(BigInt(band.lower.mantissa)>(lo<<BigInt(-band.lower.exponent)))
    assert.ok(BigInt(band.upper.mantissa)<(hi<<BigInt(-band.upper.exponent)))

    const understated=structuredClone(proof)
    understated.result.drift.upper.exponent--
    assert.throws(()=>replay(understated),/sweep evidence mismatch/)

    // Switching rims at both crossings closes the walk 29 -> 13 -> 29
    // but breaks tangent continuity.
    const splice=[...rim.slice(0,12),...seven.slice(0,3)]
    assert.throws(()=>replay({...proof,path:splice}),/broken smooth cycle/)

    // Keep the seventeen-arc proof path intact and bend an off-path arc.
    for (const h of [seven[0],routes[5][2]]) {
      const bent=structuredClone(proof)
      const value=Float64Array.of(candidate.bulges[h>>1])
      new BigUint64Array(value.buffer)[0]++
      bent.candidate.bulges[h>>1]=value[0]
      assert.throws(()=>replay(bent),/tangent label mismatch after/)
    }

    // Quadrupling the horizontal tail keeps every signed ray but cuts
    // the seven-arc ring on 31--29 away from either endpoint.
    const crossed=structuredClone(proof),points=crossed.candidate.points
    points[33][0]=points[35][0]+4*(points[33][0]-points[35][0])
    assert.throws(()=>replay(crossed),error=>{
      assert.equal(error.message,'rounded non-vertex contact')
      assert.deepEqual(new Set(error.witness.edges),new Set([routes[6][0]>>1,seven[2]>>1]))
      return true
    })
  })
}
