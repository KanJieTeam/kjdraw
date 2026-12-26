import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork,createDXFFileAdapter,createKJDrawSDK,previewAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {readExchangeTags} from './algebraic-audit-exchange-tags.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

const sdk=createKJDrawSDK()
const open=text=>sdk.readDocument(text,{format:'DXF'})
const ulp30=2**-48, ulp60=2**-47, ulp69=2**-46, ulp3=2**-51

// A and C have radius 3 and centres (0,0) and (d,0). Their only possible
// shared point on A is P=(d/2,sqrt(9-d²/4)). With a 30° start, H hits
// A at its tip, then C at x=d+3√3/2. Missing P leaves the graph connected.
// The optional vertical V passes through the 60° point of A's support.
function drawing(start,end,d,vertical) {
  return [0,'SECTION',2,'ENTITIES',
    0,'ARC',5,'A1',8,0,10,0,20,0,40,3,50,start,51,end,
    0,'LINE',5,'B1',8,0,10,2,20,1.5,11,6,21,1.5,
    0,'CIRCLE',5,'C1',8,0,10,d,20,0,40,3,
    ...(vertical?[0,'LINE',5,'D1',8,0,10,1.5,20,2,11,1.5,21,3]:[]),
    0,'ENDSEC',0,'EOF',''].join('\n')
}

const names='AHCV'
const incident=(g,id)=>g.edges.filter(e=>e.from===id || e.to===id)
  .flatMap(e=>e.uses.map(u=>names[u.source])).sort().join('')

// Every tag in these fixtures is an integer multiple of 2^-48 degrees.
// Reduce on that grid before comparing turns, including negative wraps.
function checkPhase(degrees,evidence) {
  const turn=360n<<48n,ticks=BigInt(degrees*2**48)
  const phase=(ticks%turn+turn)%turn
  const [n,q]=evidence.turn.map(BigInt)
  assert.equal(n*turn,q*phase)
  assert.equal(evidence.exact,phase===(30n<<48n) || phase===(60n<<48n))
}

async function exchange(text,counts,pieces,triangles,tip,start='AHH') {
  const rows=readExchangeTags(text),raw=rows.map(r=>r.raw)
  let doc=await open(text),g
  for (const stage of ['input','KJD','R12','2018']) {
    if (stage==='KJD') doc=await sdk.readDocument(doc.serialize(),{format:'KJD'})
    if (stage==='R12' || stage==='2018') {
      const out=String(stage==='R12'?await createDXFFileAdapter().write(doc,{version:stage}):
        await sdk.writeDocument(doc,{format:'DXF',version:stage}))
      assert.match(out,stage==='R12'?/\$ACADVER\s+1\s+AC1009\b/:/\$ACADVER\s+1\s+AC1032\b/)
      assert.deepEqual(readExchangeTags(out),rows,stage)
      doc=await open(out)
    }
    const entities=doc.listEntities().toSorted((a,b)=>a.handle.localeCompare(b.handle))
    assert.deepEqual(entities.map(e=>e.handle),rows.map(r=>r.handle))
    const ids=entities.map(e=>e.id)
    const {graph}=await previewAlgebraicNetwork(doc,{ids,expectedRevision:doc.revision})
    g=JSON.parse(JSON.stringify(graph))
    const ev=auditNetwork(raw,g)
    assert.deepEqual([ev.vertices,ev.edges,ev.contacts,ev.topology.faces],counts,stage)
    assert.equal(ev.topology.components,1)
    assert.equal(ev.tangencies,0)
    assert.deepEqual(ev.correspondence.routes.map(r=>r.path.length),pieces,stage)
    const shells=g.faces.filter(f=>f.shell!==null).map(f=>g.walks[f.shell])
    const small=shells.filter(w=>w.length===3).map(w=>
      w.map(h=>names[g.edges[h>>1].uses[0].source]).sort().join('')).sort()
    assert.deepEqual(small,triangles,stage)
    const [bound]=g.angleBounds
    assert.equal(incident(g,bound.start),start)
    assert.equal(incident(g,bound.end),tip)
    checkPhase(raw[0].startAngleDegrees,ev.angles[0].evidence)
    checkPhase(raw[0].endAngleDegrees,ev.angles[1].evidence)
  }
  return {raw,g}
}

// X=d/2, in units of 2^-52. For 1 < X < 1.5, a=acos(X/3) lies
// between 60° and 72°. cos(5a) increases through cos(15°) at 69°.
// T5(n/q)=t/q^5. Compare 4 cos²(5a)-2 with √3 using integers only.
function side69(n) {
  const q=3n<<52n
  assert.ok(n>(1n<<52n) && 2n*n<q)
  const t=16n*n**5n-20n*n**3n*q**2n+5n*n*q**4n
  const u=4n*t*t-2n*q**10n
  assert.ok(t>0n && u>0n)
  return u*u-3n*q**20n
}

// Restore the source and its true proxy. All walks still close, but
// the two involved routes bypass an intersection inside their trims.
function rejectMiss(good,lost,key) {
  const bad=structuredClone(lost.g)
  assert.equal(bad.exponent,good.g.exponent)
  bad.sources[0]=good.raw[0]
  bad.points[bad.angleBounds[0][key]]=good.g.points[good.g.angleBounds[0][key]]
  assert.throws(()=>auditNetwork(good.raw,bad),/missing cross-support contact/)
}

test('a 69° export drift opens the A-H-C loop while the 30° line junction remains',async()=>{
  const n=4841837292101230n,d=Number(n)*ulp3
  assert.ok(side69(n-1n)>0n && side69(n)<0n)
  // |dx/d(degree)| = 3 sin(a) π/180 > 6/180 near 69°. Losing
  // one degree ULP moves x beyond the entire bracket of width 2^-52.
  assert.ok(ulp69*6>180*2**-52)
  const drift=(69*Math.PI/180)*180/Math.PI
  assert.equal(drift,69-ulp69)
  const hit=(a,b)=>exchange(drawing(a,b,d,false),[8,9,3,3],[2,3,4],['ACH'],'A')
  const good=await hit(30,69)
  await hit(-330,429)
  await hit(390,-291)
  const lost=await exchange(drawing(30,drift,d,false),[7,7,2,2],[1,3,3],[],'A')
  assert.throws(()=>auditNetwork(good.raw,lost.g),/degree source mismatch/)
  rejectMiss(good,lost,'end')

  // Move only the 30° start. H now either crosses the open arc or
  // misses it entirely, while the A-C cut at P survives both changes.
  const cross=await exchange(drawing(30-ulp30,69,d,false),[9,10,3,3],[3,3,4],['ACH'],'A','A')
  const miss=await exchange(drawing(30+ulp30,69,d,false),[8,8,2,2],[2,2,4],[],'A','A')
  assert.equal(cross.raw[0].startAngle,good.raw[0].startAngle)
  rejectMiss(cross,miss,'start')
})

// Match C's vertices by incident sources. Its two seams are distinguished
// by the outgoing half of the CCW circle, independently of vertex indices.
function circleVertices(g) {
  const slots=new Map()
  for (const e of g.edges) for (const u of e.uses) if (u.source===2) {
    const id=u.reverse?e.to:e.from,key=incident(g,id)+u.half
    assert.ok(!slots.has(key))
    slots.set(key,id)
  }
  return slots
}

function staleCuts(left,right) {
  const bad=structuredClone(left.g),slots=circleVertices(right.g)
  assert.equal(bad.exponent,right.g.exponent)
  bad.sources[2]=right.raw[2]
  for (const [key,id] of circleVertices(bad)) {
    assert.ok(slots.has(key))
    bad.points[id]=right.g.points[slots.get(key)]
  }
  return bad
}

test('r=3 at 60° separates a five-edge junction from a tiny A-C-V face by one centre ULP',async()=>{
  const run=(i,end,...expected)=>exchange(drawing(30,end,3+i*ulp3,true),...expected)
  // At d=3, P is exactly the A endpoint and both C and V split there.
  // The preceding binary64 value has identical radians but stops before C and V.
  const below=await run(0,60-ulp60,[10,10,3,2],[1,3,4,2],[],'A')
  const exact=await run(0,60,[9,10,5,3],[1,3,4,2],['ACH'],'ACCVV')
  assert.equal(below.raw[0].endAngle,exact.raw[0].endAngle)
  assert.throws(()=>auditNetwork(exact.raw,below.g),/degree source mismatch/)

  // On the upper arc x decreases. For d<3, P is beyond the trim and V
  // connects A to C. For d>3, P precedes V and closes a second small face.
  const left=await run(-1,60,[10,11,4,3],[1,3,4,3],[],'AVV')
  const right=await run(1,60,[11,13,5,4],[2,3,5,3],['ACH','ACV'],'AVV')
  assert.throws(()=>auditNetwork(right.raw,staleCuts(left,right)),/missing cross-support contact/)

  // Extend A past both possible P positions. Counts and all contacts
  // now agree, yet P and the V cut exchange order along A.
  assert.ok(ulp60*6>180*ulp3/2)
  const both=i=>run(i,60+ulp60,[12,14,5,4],[3,3,5,3],i<0?['ACV']:['ACH','ACV'],'A')
  const a=await both(-1),b=await both(1)
  for (const [g,first] of [[a.g,'AAVV'],[b.g,'AACC']]) {
    const {start}=g.angleBounds[0]
    const edge=g.edges.find(e=>e.uses[0].source===0 && (e.from===start || e.to===start))
    assert.equal(incident(g,edge.from===start?edge.to:edge.from),first)
  }
  assert.throws(()=>auditNetwork(b.raw,staleCuts(a,b)),/nonconsecutive or duplicate edge/)
})

// The SDK can keep the finite turn even when the unreduced product
// overflows. Both phases of the audit must use the same decoding rules.
test('sweep construction and replay retain overflowing SDK degrees in either direction',async()=>{
  const options={degreeMode:'sdk'}
  const phase=x=>Number((BigInt(x)%360n+360n)%360n)
  const radians=x=>Number(BigInt(x)%360n)*Math.PI/180
  for (const d of [2**1023,-(2**1023),Number.MAX_VALUE,-Number.MAX_VALUE]) {
    for (const clockwise of [false,true]) {
      const turns=[d,90,270].sort((a,b)=>phase(a)-phase(b))
      if (clockwise) turns.reverse()
      const raw=turns.map((start,i)=>{
        const end=turns[(i+1)%turns.length]
        return {center:[0,0,0],radius:2,clockwise,startAngleDegrees:start,endAngleDegrees:end,
          startAngle:radians(start),endAngle:radians(end)}
      })
      const graph=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(structuredClone(raw))))
      assert.throws(()=>auditSweep(raw,graph),/degree\/radian mismatch/)
      const proof=auditSweep(raw,graph,options)
      assert.ok(proof)
      const stored=JSON.parse(JSON.stringify(proof))
      assert.deepEqual(replaySweep(raw,graph,stored,options),proof)
      assert.throws(()=>replaySweep(raw,graph,stored),/degree\/radian mismatch/)
    }
  }
})
