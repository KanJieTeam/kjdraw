import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// Exact vertex ranks, with both rims oriented CCW. Follow the angle arc
// in its original direction even when reversing the entire input.
const fixtures=[
  {id:186,vertices:27,edges:32,exterior:[40],
    rims:[[17,26,23,21,18],[19,20,24,22,21]],contact:21,
    // Source 0 overlaps source 1 through both nested circles.
    sources:[0,1],chain:[12,18,20,22,23,25],bridge:18,crossings:[-1,-2,2,1],
    shells:[[18,20,19,21],[20,18,17,26,23,22,24],[20,22,21,19],
      [22,20,24],[22,23,21],[5,4,1]]},
  {id:277,vertices:34,edges:38,exterior:[2,2,40],
    rims:[[2,3,11,15,5],[23,17,14,19,21,25,28,26,24]],
    // The clockwise arc leaves the five-arc circle at 11 and reaches
    // the nine-arc circle at 17. The latter includes two bulge sources.
    sources:[6],chain:[1,0,3,6,11,17,20,21,22,10],bridge:11,crossings:[-1,1,-2,2],
    shells:[[23,17,20,25,28,26,24],[17,14,19,20],[19,21,20],[21,25,20],
      [5,2,3,6,4],[15,5,4,6,11],[3,11,6,7,6]]}
]
const inputs=Array.from(mixedAngleCases(278))
function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}

// Rotate directed walks to their unique least vertex in these fixtures.
function cycle(row) {
  const i=row.indexOf(Math.min(...row))
  return row.slice(i).concat(row.slice(0,i)).join()
}

const q=1n<<1074n
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}
const det=(a,b)=>a.x*b.y-a.y*b.x
const dot=(a,b)=>a.x*b.x+a.y*b.y

// Endpoint and arc midpoint coordinates in units of 1/(2 q²). Their
// corresponding distances give a lower check on the extra motion.
const ticks=({mantissa,exponent})=>BigInt(mantissa)<<BigInt(2149+exponent)
function sampleMotion({edges},{base,candidate}) {
  function samples({points,bulges}) {
    const xy=points.map(p=>p.map(units))
    const mids=edges.map(({from,to},i)=>{
      const [x,y]=xy[from],[u,v]=xy[to],k=units(bulges[i])
      return [q*(x+u)+k*(v-y),q*(y+v)-k*(u-x)]
    })
    return xy.map(([x,y])=>[2n*q*x,2n*q*y]).concat(mids)
  }
  const before=samples(base)
  let peak=0n
  for (const [i,[x,y]] of samples(candidate).entries()) {
    const [u,v]=before[i],d=(x-u)**2n+(y-v)**2n
    if (d>peak) peak=d
  }
  return peak
}

function inspect(fixture,raw,reverse,{edges,walks,faces},{path,labels,candidate}) {
  const {rims,chain,contact,sources,crossings,shells,exterior}=fixture
  const at=h=>edges[h>>1][h%2?'to':'from']
  const outside=faces.filter(f=>f.shell===null)
  assert.equal(outside.length,1)
  assert.deepEqual(outside[0].holes.map(i=>walks[i].length).sort((a,b)=>a-b),exterior)
  const inside=faces.filter(f=>f.shell!==null)
  assert.ok(inside.every(f=>!f.holes.length))
  assert.deepEqual(inside.map(f=>cycle(walks[f.shell].map(at))).sort(),shells.map(cycle).sort())

  const xy=candidate.points.map(p=>p.map(units))
  const half=new Map(),rays=[]
  for (let h=0;h<2*edges.length;h++) {
    const a=at(h),b=at(h^1),key=[a,b].join()
    assert.ok(!half.has(key))
    half.set(key,h)
    // The initial tangent is the chord times (q - i p)^2.
    const x=xy[b][0]-xy[a][0],y=xy[b][1]-xy[a][1]
    const p=units(candidate.bulges[h>>1])*(h%2?-1n:1n)
    const c=q*q-p*p,s=2n*q*p
    rays.push({x:c*x+s*y,y:c*y-s*x,p})
  }
  const stepsOf=row=>row.slice(1).map((v,i)=>half.get([row[i],v].join()))
  function route(row,closed) {
    const steps=stepsOf(closed?[...row,row[0]]:row)
    for (const [i,h] of steps.entries()) {
      assert.ok(Number.isInteger(h))
      if (closed) assert.ok(rays[h].p>0n)
      if (!closed && !i) continue
      const prev=steps.at(i-1)^1
      assert.equal(labels[h],-labels[prev])
      assert.equal(det(rays[h],rays[prev]),0n)
      assert.ok(dot(rays[h],rays[prev])<0n)
    }
    return steps
  }
  const rings=rims.map(row=>route(row,true)),arc=route(chain,false)
  assert.ok(rings.some(r=>cycle(r)===cycle(path)))
  if (contact!==undefined) {
    for (const back of [false,true]) {
      const [outer,inner]=rings.map((r,i)=>{
        const j=rims[i].indexOf(contact)
        return back?r.at(j-1)^1:r[j]
      })
      const a=rays[outer],b=rays[inner]
      assert.equal(labels[outer],labels[inner])
      assert.equal(det(a,b),0n)
      assert.ok(dot(a,b)>0n)
      // Curvature magnitude is proportional to |p| / |ray|.
      assert.ok(a.p**2n*dot(b,b)<b.p**2n*dot(a,a))
    }
  }
  const sourceIndex=i=>reverse?raw.length-1-i:i
  const index=sourceIndex(sources[0])
  const uses=edges.flatMap(({uses},i)=>uses.filter(u=>u.source===index)
    .map(u=>2*i+Number(u.reverse!==reverse)))
  assert.deepEqual(uses.sort((a,b)=>a-b),arc.toSorted((a,b)=>a-b))
  const hits=[]
  for (const h of arc) {
    assert.ok(raw[index].clockwise!==reverse?rays[h].p<0n:rays[h].p>0n)
    assert.deepEqual(edges[h>>1].uses.map(u=>sourceIndex(u.source)).sort((a,b)=>a-b),sources)
    for (const [i,ring] of rings.entries()) {
      const t=ring.find(k=>at(k)===at(h))
      if (t===undefined) continue
      const d=det(rays[h],rays[t])
      assert.notEqual(d,0n)
      assert.notEqual(Math.abs(labels[h]),Math.abs(labels[t]))
      hits.push(d<0n?-(i+1):i+1) // negative enters the CCW rim
    }
  }
  assert.deepEqual(hits,crossings)
  const bridge=arc[chain.indexOf(fixture.bridge)]
  assert.ok(Number.isInteger(bridge))
  return {rings,bridge,corner:stepsOf([...shells[0],shells[0][0]])}
}

for (const fixture of fixtures) for (const reverse of [false,true]) {
  const {id,vertices,edges,exterior,shells}=fixture
  test(`mixed angle ${id} five-arc closure and crossing chain (${reverse?'reversed':'forward'})`,async()=>{
    const {id:name,raw:rows}=inputs[id]
    assert.equal(name,'angle/random/'+id)
    const raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const proof=auditSweep(raw,graph)
    assert.equal(proof?.result.status,'constructed')
    const {result}=proof,components=exterior.length
    assert.equal(result.size,proof.path.length)
    assert.deepEqual(result.topology,{vertices,edges,halfEdges:2*edges,components,
      faces:shells.length+1,walks:shells.length+components})
    const {rings,bridge,corner}=inspect(fixture,raw,reverse,graph,proof)
    const extra=ticks(result.drift.extra),upper=ticks(result.drift.upper)
    const motion=sampleMotion(graph,proof)
    assert.ok(motion>0n && motion<=extra**2n && extra<upper)
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    assert.deepEqual(replay(proof),proof)
    const withPath=path=>({...proof,path,result:{...result,size:path.length}})
    for (const ring of rings) for (const path of [ring,ring.toReversed().map(h=>h^1)]) {
      const other=withPath(path)
      assert.deepEqual(replay(other),other)
    }
    // The first shell switches between the angle chain and a rim at
    // its second vertex. A valid face walk is not a smooth circuit.
    assert.throws(()=>replay(withPath(corner)),/broken smooth cycle/)

    const relabeled=structuredClone(proof)
    relabeled.labels[bridge]*=-1
    assert.throws(()=>replay(relabeled),/tangent label mismatch before/)
    const bent=structuredClone(proof),i=bridge>>1
    const value=Float64Array.of(bent.candidate.bulges[i])
    new BigUint64Array(value.buffer)[0]++
    bent.candidate.bulges[i]=value[0]
    assert.throws(()=>replay(bent),/tangent label mismatch after/)

    const forged=structuredClone(proof)
    forged.result.topology.faces--
    assert.throws(()=>replay(forged),/sweep evidence mismatch/)
    // Exact similarity keeps all joins and faces, but the old displacement
    // fails even at a sampled point. Replay must recompute it.
    const scaled=structuredClone(proof)
    scaled.candidate.points=scaled.candidate.points.map(p=>p.map(x=>x*2**40))
    assert.ok(sampleMotion(graph,scaled)>upper**2n)
    assert.throws(()=>replay(scaled),/sweep evidence mismatch/)
    for (const field of ['extra','upper']) {
      const short=structuredClone(proof)
      short.result.drift[field].exponent--
      assert.throws(()=>replay(short),/sweep evidence mismatch/)
    }
  })
}
