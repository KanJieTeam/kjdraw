import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {baseline} from './algebraic-audit-recovery.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {fitForest} from './algebraic-audit-sweep-fit.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'
import {bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'

const id='angle/random/479'
const {raw:rows}=Array.from(mixedAngleCases(480)).find(c=>c.id===id)
const topology={vertices:26,edges:32,halfEdges:64,walks:10,faces:9,components:2}

// Vertices are exact ranks. Each p is a signed numerator over 2048.
// The offline length solution multiplies primitive chord directions.
// Keep the short branches on their smooth strands. The two tips of
// the almost complete arc, 16 and 17, round to the same point.
const strands=[
  {
    vertices:[0,3,10,12,13,11,9,0],anchor:0,direction:[3n,-4n],
    p:[1024,512,64,236,264,256,1024],
    lengths:[35227114927188,9614242120760,34818190,27683396,
      53064006,24761107800,1797902135252]
  },
  {
    vertices:[15,22,20,19,14,9,5,1,2,3,4],anchor:7,direction:[1n,-2n],
    p:[256,64,256,264,256,576,512,256,264,64],
    lengths:[1,1,14385589328,27051580248,36932606280,124441652595,
      62419946138,4592514713429,24870271486,1]
  },
  {
    vertices:[16,14,11,7,8,10,18,19,23,17],anchor:5,direction:[2n,1n],
    p:[64,389,512,576,256,512,304,64,256],
    lengths:[1,18540002160,55948855187,11844267957,13274707360,8907328638560,25878910816,1,1]
  },
  {
    vertices:[6,8,12,18,20,25],anchor:0,direction:[1n,0n],
    p:[0,0,0,0,0],lengths:[1,36767107051250,12614804327950,19199941306480,1]
  },
  {vertices:[21,24],anchor:0,direction:[1n,1n],p:[-512],lengths:[2**45]}
]

const mul=([x,y],[a,b])=>[x*a-y*b,x*b+y*a]
const abs=x=>x<0n?-x:x
function primitive([x,y]) {
  let a=abs(x),b=abs(y)
  while (b) [a,b]=[b,a%b]
  return [x/a,y/a]
}

// For z = 2048 + ip the terminal tangent of chord d is d*z^2.
// Advancing by (z_i*z_next)^2 aligns the next initial tangent with it.
// Conjugate both factors to work backwards from a short interior chord.
function offsets({p,anchor,direction,lengths}) {
  const chords=[]
  chords[anchor]=direction
  for (const step of [-1,1]) {
    const z=i=>[2048n,BigInt(step*p[i])]
    for (let i=anchor+step;i>=0 && i<p.length;i+=step) {
      const w=mul(z(i-step),z(i))
      chords[i]=primitive(mul(chords[i-step],mul(w,w)))
    }
  }
  const points=[[0n,0n]]
  for (const [i,d] of chords.entries()) {
    assert.ok(Number.isSafeInteger(lengths[i]) && lengths[i]>0)
    points.push(points.at(-1).map((x,j)=>x+d[j]*BigInt(lengths[i])))
  }
  return points
}

function construct({edges},local) {
  const half=new Map()
  for (const [i,{from,to}] of edges.entries()) {
    half.set([from,to].join(),2*i)
    half.set([to,from].join(),2*i+1)
  }
  assert.equal(half.size,topology.halfEdges)
  const labels=Array.from({length:topology.halfEdges},(_,h)=>h+1)
  const xy=[],bulges=[]
  xy[10]=[0n,0n]
  xy[21]=[2n**45n,-(2n**46n)]
  const routes=strands.map(strand=>{
    const {vertices,p}=strand,local=offsets(strand)
    assert.equal(local.length,vertices.length)
    const a=vertices.findIndex(v=>xy[v])
    assert.ok(a>=0)
    const shift=xy[vertices[a]].map((x,j)=>x-local[a][j])
    for (const [i,v] of vertices.entries()) {
      const point=local[i].map((x,j)=>x+shift[j])
      if (xy[v]) assert.deepEqual(point,xy[v],`open join at ${v}`)
      else xy[v]=point
    }

    // Rebuild the signed classes from consecutive edges, independently
    // of input orientation and of the sweep path search.
    const route=vertices.slice(1).map((v,i)=>{
      const h=half.get([vertices[i],v].join())
      assert.ok(Number.isInteger(h))
      assert.equal(bulges[h>>1],undefined)
      bulges[h>>1]=(h%2?-p[i]:p[i])/2048 || 0
      return h
    })
    for (const [i,h] of route.entries()) {
      if (!i && vertices[0]!==vertices.at(-1)) continue
      const k=route.at(i-1)^1
      labels[Math.max(h,k)]=-Math.min(h,k)-1
    }
    return route
  })
  assert.equal(bulges.filter(Number.isFinite).length,topology.edges)
  // The local similarity has multiplier 37+i. Convert only after the
  // integer translation and check that scaling loses no low bits.
  const points=xy.map(([x,y])=>{
    const pair=local?[37n*x-y+(219n<<44n),37n*y+x-(46n<<44n)]:[x,y]
    return pair.map(n=>{
      const v=Number(n)*(local?2**-50:1)
      assert.equal(BigInt(v*(local?2**50:1)),n)
      return v
    })
  })
  return {image:{points,bulges},labels,path:routes[0]}
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2]||0,a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}

function shift(c,sign) {
  const dx=sign*100_000_000,dy=sign*1_000_000
  if (Array.isArray(c)) return [c[0]+dx,c[1]+dy,c[2],c[3]+dx,c[4]+dy]
  const [x,y,z]=c.center
  return {...c,center:[x+dx,y+dy,z]}
}

for (const local of [false,true]) for (const reverse of [false,true]) {
  test(`${id} nonuniform seven-arc closure, local ${local}, reversed ${reverse}`,async()=>{
    const input=local?rows.map(c=>shift(c,1)):rows
    if (local) assert.deepEqual(input.map(c=>shift(c,-1)),rows)
    const raw=reverse?input.toReversed().map(flip):input
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
    assert.deepEqual(base.points[16],base.points[17])
    const prior=verifyRecoveryBase(raw,graph,network,base)
    const {image,labels,path}=construct(graph,local)
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    function certify(candidate) {
      assert.notDeepEqual(candidate.points[16],candidate.points[17])
      const drift=recoveryDrift(graph,base,candidate,prior.upper)
      const result={status:'constructed',size:7,topology,drift}
      const proof={base,labels,path,bound:null,candidate,result}
      assert.deepEqual(replay(proof),proof)
      return proof
    }

    // Check both images from scratch. Fitting scales the integer grid
    // into the original coordinate range. Bound the full displacement,
    // including the certified error of the nearest projection.
    if (!local) certify(image)
    const proof=certify(local?image:fitForest(graph,base,image,true))
    const {mantissa,exponent}=proof.result.drift.upper
    assert.ok(BigInt(mantissa)<((local?5n:4_000_000n)<<BigInt(-exponent)))
    const band=bracketHausdorff(raw,graph,proof)
    assert.deepEqual(replayHausdorff(raw,graph,proof,JSON.parse(JSON.stringify(band))),band)
    const [lo,hi,u]=local?[8n,11n,4n]:[2_638_927n,2_638_931n,1n]
    assert.ok(u*BigInt(band.lower.mantissa)>(lo<<BigInt(-band.lower.exponent)))
    assert.ok(u*BigInt(band.upper.mantissa)<(hi<<BigInt(-band.upper.exponent)))

    const bent=structuredClone(proof),i=path[1]>>1
    const value=Float64Array.of(bent.candidate.bulges[i])
    new BigUint64Array(value.buffer)[0]++
    bent.candidate.bulges[i]=value[0]
    assert.throws(()=>replay(bent),/tangent label mismatch after/)

    // Along the ray from 8 towards 6, in units of 2^44 original grid
    // steps, the arc 1--5 is between 9 and 10, the rim beyond 12.
    // Crossing just the first arc preserves all signed tangent classes.
    const crossed=structuredClone(proof),p=crossed.candidate.points
    p[6]=p[8].map((x,j)=>x+(p[6][j]-x)*11*2**44)
    assert.throws(()=>replay(crossed),error=>{
      assert.equal(error.message,'rounded non-vertex contact')
      const contact=error.witness.edges.map(j=>{
        const {from,to}=graph.edges[j]
        return [Math.min(from,to),Math.max(from,to)]
      })
      assert.deepEqual(new Set(contact),new Set([[6,8],[1,5]]))
      return true
    })

    const short=structuredClone(proof)
    short.result.drift.upper.exponent--
    assert.throws(()=>replay(short),/sweep evidence mismatch/)
  })
}
