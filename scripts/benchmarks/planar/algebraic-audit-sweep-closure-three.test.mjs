import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

const id='angle/random/347'
const {raw:rows}=Array.from(mixedAngleCases(348)).find(c=>c.id===id)
const topology={vertices:33,edges:43,halfEdges:86,walks:14,faces:13,components:2}

// Exact vertex ranks in CCW order. The first rim combines four overlapping
// sources. The other two meet at 22 and 26, with a reversed use on 31->30.
const rims=[[7,9,16,25,24],[22,21,23,26,32,31,30],[22,14,8,10,13,17,26,28,27]]
const arcs=[[12,13,18,20,14,3,2,6,11],[8,5,6,17,19,18,15],[4,3,0,1]]
const line=[5,10,20,23,27,29]
const close=r=>[...r,r[0]]
const sources=[
  [25,16],[25,16,9,7,24],[7,24,25],[24,25,16,9],arcs[0],close(rims[1]),
  arcs[1].toReversed(),close(rims[2]),[30,31],line,arcs[2].toReversed()
]
const outside=[rims[0].toReversed(),[3,14,22,30,31,32,26,17,6,2,3,0,1,0]]
const shells=[
  rims[0],[12,13,10,5,6,11,6,17,13],[13,18,15,18,20,10],[18,13,17,19],
  [20,18,19,17,26,23],[20,14,8,10],[14,20,23,21,22],[14,3,4,3,2,6,5,8],
  [21,23,27,22],[23,26,28,27],[26,32,31,30,22,27,29,27,28],[8,5,10]
]

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2]||0,a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}
const back=path=>path.toReversed().map(h=>h^1)
const cycle=row=>row.map((_,i)=>row.slice(i).concat(row.slice(0,i)).join()).sort()[0]
const sorted=row=>row.toSorted((a,b)=>a-b)

// Rebuild the signed classes from the seven strands, independently of
// edge storage order and of the circuit chosen by the sweep search.
function signature({points,edges,walks,faces},reverse) {
  assert.equal(points.length,topology.vertices)
  assert.equal(edges.length,topology.edges)
  assert.equal(walks.length,topology.walks)
  assert.equal(faces.length,topology.faces)
  const at=h=>edges[h>>1][h%2?'to':'from']
  const half=new Map(),labels=[]
  for (let h=0;h<topology.halfEdges;h++) {
    half.set([at(h),at(h^1)].join(),h)
    labels.push(h+1)
  }
  assert.equal(half.size,topology.halfEdges)
  const path=row=>row.slice(1).map((v,i)=>{
    const h=half.get([row[i],v].join())
    assert.ok(Number.isInteger(h))
    return h
  })
  const rings=rims.map(row=>path(close(row)))
  const strands=[...rings,...arcs.map(path),path(line)]
  assert.deepEqual(sorted(strands.flat().map(h=>h>>1)),[...edges.keys()])
  for (const [s,row] of strands.entries()) for (const [i,h] of row.entries()) {
    if (!i && s>=rings.length) continue
    const k=row.at(i-1)^1
    labels[Math.max(h,k)]=-Math.min(h,k)-1
  }
  const uses=sources.map(()=>[])
  for (const [i,e] of edges.entries()) for (const u of e.uses)
    uses[u.source].push(2*i+Number(u.reverse))
  for (const [i,row] of sources.entries()) {
    const index=reverse?sources.length-1-i:i
    assert.deepEqual(sorted(uses[index]),sorted(path(reverse?row.toReversed():row)))
  }

  assert.deepEqual(sorted(walks.flat()),[...labels.keys()])
  const owners=faces.flatMap(f=>f.shell===null?f.holes:[f.shell,...f.holes])
  assert.deepEqual(sorted(owners),[...walks.keys()])
  const boundary=i=>cycle(walks[i].map(at))
  const exterior=faces.filter(f=>f.shell===null),inside=faces.filter(f=>f.shell!==null)
  assert.equal(exterior.length,1)
  assert.deepEqual(exterior[0].holes.map(boundary).sort(),outside.map(cycle).sort())
  assert.ok(inside.every(f=>!f.holes.length))
  assert.deepEqual(inside.map(f=>boundary(f.shell)).sort(),shells.map(cycle).sort())
  return {at,labels,rings,strands}
}

// Lift before subtraction, including at the translated line crossings.
const q=1n<<1074n
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}
const det=(a,b)=>a.x*b.y-a.y*b.x
const lower=({x,y})=>Number(y<0n || y===0n && x<0n)
const mul=([x,y],[u,v])=>[x*u-y*v,x*v+y*u]

function inspect({walks},{at,labels,rings,strands},{points,bulges}) {
  assert.equal(points.length,topology.vertices)
  assert.equal(bulges.length,topology.edges)
  const xy=points.map(p=>p.map(units)),fans=xy.map(()=>[]),rays=[]
  assert.equal(new Set(xy.map(p=>p.join())).size,topology.vertices)
  for (let h=0;h<labels.length;h++) {
    const [a,b]=xy[at(h)],[u,v]=xy[at(h^1)]
    const p=units(bulges[h>>1])*(h%2?-1n:1n)
    // The outgoing tangent is the directed chord times (q - ip)^2.
    const c=q*q-p*p,s=2n*p*q,x=c*(u-a)+s*(v-b),y=c*(v-b)-s*(u-a)
    const fan=fans[at(h)],ray={h,x,y,p}
    const first=fan.find(r=>det(r,ray)===0n)
    const label=first?(x*first.x+y*first.y>0n?1:-1)*(first.h+1):h+1
    assert.equal(label,labels[h],`signed tangent at half-edge ${h}`)
    fan.push(ray)
    rays.push(ray)
  }
  for (const row of strands) for (const h of row)
    assert.ok(row===strands.at(-1)?rays[h].p===0n:rays[h].p>0n)

  // A positive real part at every proper prefix and zero at the end
  // certify sum atan(p/q) = pi/2, excluding extra turns on each rim.
  for (const ring of rings) {
    let z=[1n,0n]
    for (const h of ring) {
      assert.ok(z[0]>0n)
      z=mul(z,[q,rays[h].p])
    }
    assert.equal(z[0],0n)
    assert.ok(z[1]>0n)
  }
  // In every left-face walk the incoming twin follows the outgoing
  // half-edge counterclockwise, including at both three-way junctions.
  const ccw=[]
  for (const fan of fans) {
    fan.sort((a,b)=>lower(a)-lower(b) || (det(a,b)>0n?-1:det(a,b)<0n?1:0))
    for (const [i,{h}] of fan.entries()) ccw[h]=fan[(i+1)%fan.length].h
  }
  for (const walk of walks) for (const [i,h] of walk.entries()) assert.equal(ccw[h],walk.at(i-1)^1)
}

// Replace the isolated rim by an enclosing circle. For z=q+ip, changing
// conjugate(z)^2 to z^2 advances the radius by 4 atan(p/q). These five
// integer factors give a common radius of 30525625 before scaling.
function enclose({points,bulges},ring) {
  const factors=[[8,1],[4,1],[32,9],[2,1],[2,1]]
  // Distance from a chord midpoint is at most half the chord length
  // times max(1, |bulge|), so every old atom lies within 3 * extent.
  const extent=Math.max(1,...points.flat().map(Math.abs))*Math.max(1,...bulges.map(Math.abs))
  const scale=2**Math.ceil(Math.log2(extent))
  for (const [i,h] of ring.entries()) {
    const z=factors.map(([q,p],j)=>[q,j<i?p:-p]).reduce(mul)
    const [x,y]=mul(z,z),[q,p]=factors[i]
    assert.equal(x*x+y*y,30525625**2)
    points[rims[0][i]]=[x*scale,y*scale || 0]
    bulges[h>>1]=(h%2?-p:p)/q
  }
}

for (const reverse of [false,true]) {
  test(`${id} simultaneous 5/7/9-arc closure (${reverse?'reversed':'forward'})`,async()=>{
    const raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const spec=signature(graph,reverse),{rings}=spec
    const proof=auditSweep(raw,graph)
    assert.equal(proof?.result.status,'constructed')
    assert.equal(proof.result.size,proof.path.length)
    assert.equal(proof.bound,null)
    assert.deepEqual(proof.result.topology,topology)
    assert.deepEqual(proof.labels,spec.labels)
    assert.ok(rings.some(r=>cycle(r)===cycle(proof.path)))
    inspect(graph,spec,proof.candidate)
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    const withPath=path=>({...proof,path,result:{...proof.result,size:path.length}})
    assert.deepEqual(replay(proof),proof)
    for (const ring of rings) {
      for (const path of [ring,back(ring)]) {
        const other=withPath(path)
        assert.deepEqual(replay(other),other)
      }
      // Damage each rim independently, including those omitted by proof.path.
      const bad=structuredClone(proof),h=ring[0]
      bad.labels[h]*=-1
      assert.throws(()=>replay(bad),/tangent label mismatch before/)
      const bent=structuredClone(proof),k=bent.candidate.bulges
      const value=Float64Array.of(k[h>>1])
      new BigUint64Array(value.buffer)[0]++
      k[h>>1]=value[0]
      assert.throws(()=>inspect(graph,spec,bent.candidate),/signed tangent/)
      assert.throws(()=>replay(bent),/tangent label mismatch after/)
    }
    // Switching rims at 22 and 26 still closes a simple CCW route.
    const splice=rings[1].slice(0,3).concat(rings[2].slice(6))
    assert.throws(()=>replay(withPath(splice)),/broken smooth cycle/)
    const nested=structuredClone(proof)
    enclose(nested.candidate,rings[0])
    inspect(graph,spec,nested.candidate)
    assert.throws(()=>replay(nested),/incorrect face ownership/)
    const forged=structuredClone(proof)
    forged.result.topology.components--
    assert.throws(()=>replay(forged),/sweep evidence mismatch/)
    const short=structuredClone(proof)
    short.result.drift.upper.exponent--
    assert.throws(()=>replay(short),/sweep evidence mismatch/)
  })
}
