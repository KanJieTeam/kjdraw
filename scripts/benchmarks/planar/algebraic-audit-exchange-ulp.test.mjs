import assert from 'node:assert/strict'
import test from 'node:test'
import {createDXFFileAdapter,createKJDrawSDK,previewAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'

const sdk=createKJDrawSDK(), legacy=createDXFFileAdapter()
const open=text=>sdk.readDocument(text,{format:'DXF'})
const identities=[['A1','ARC'],['B1','LINE'],['C1','LINE']]
const byHandle=(a,b)=>parseInt(a.handle,16)-parseInt(b.handle,16)
const X=2420918646050615*2**-51
const ulp30=2**-48, ulp60=2**-47, ulp69=2**-46, ulpX=2**-52

function fixture(start,end,x) {
  return [0,'SECTION',2,'ENTITIES',
    0,'ARC',5,'A1',8,0,10,0,20,0,30,0,40,3,50,start,51,end,
    0,'LINE',5,'B1',8,0,10,2,20,1.5,30,0,11,3,21,1.5,31,0,
    0,'LINE',5,'C1',8,0,10,x,20,2,30,0,11,x,21,3,31,0,
    0,'ENDSEC',0,'EOF',''].join('\n')
}

// Read only the three fixture records. Keep the source tags as the oracle
// even if an export and the SDK's subsequent import agree on a changed value.
function readCuts(text) {
  const lines=text.trim().split(/\r?\n/).map(s=>s.trim()), rows=[]
  assert.equal(lines.length%2,0)
  let row,inside=false
  for (let i=0;i<lines.length;i+=2) {
    const code=Number(lines[i]),value=lines[i+1]
    if (code===2 && value==='ENTITIES') inside=true
    if (!inside) continue
    if (code===0) {
      if (value==='ENDSEC') break
      row={type:value}
      rows.push(row)
    } else if (code===5) row.handle=value
    else if ([10,20,30,11,21,31,40,50,51,210,220,230].includes(code)) {
      assert.ok(!Object.hasOwn(row,code) && value && Number.isFinite(Number(value)))
      row[code]=Number(value)
    }
  }
  rows.sort(byHandle)
  assert.deepEqual(rows.map(e=>[e.handle,e.type]),identities)
  for (const r of rows) assert.deepEqual([r[210]??0,r[220]??0,r[230]??1],[0,0,1])
  const [a,...segments]=rows
  const arc={center:[a[10],a[20],a[30]??0],radius:a[40],clockwise:false,
    startAngleDegrees:a[50],endAngleDegrees:a[51],
    startAngle:a[50]*Math.PI/180,endAngle:a[51]*Math.PI/180}
  return [arc,...segments.map(l=>{
    assert.deepEqual([l[30]??0,l[31]??0],[0,0])
    return [l[10],l[20],0,l[11],l[21]]
  })]
}

function check(raw,g,horizontal,vertical) {
  const {vertices,edges,uses,contacts,tangencies,topology,correspondence}=auditNetwork(raw,g)
  const cuts=[horizontal,vertical]
  const hits=cuts.filter(c=>c!=='miss').length, crosses=cuts.filter(c=>c==='cross').length
  // Every hit splits a line. Only an interior crossing adds a vertex
  // and splits the arc. The two short lines never meet each other.
  const atoms=3+hits+crosses
  assert.deepEqual([vertices,edges,uses,contacts,tangencies],[6+crosses,atoms,atoms,hits,0])
  assert.deepEqual([topology.components,topology.walks,topology.faces],[3-hits,3-hits,1])
  assert.deepEqual(correspondence.routes.map(r=>r.path.length),
    [1+crosses,...cuts.map(c=>c==='miss'?1:2)])
  const [bound]=g.angleBounds
  for (const [i,key] of ['start','end'].entries()) {
    const id=bound[key],tip=cuts[i]==='tip'
    assert.equal(bound[key+'Exact'],tip)
    const incident=g.edges.filter(e=>e.from===id || e.to===id)
    assert.deepEqual(incident.map(e=>e.uses[0].source).sort(),tip?[0,i+1,i+1]:[0])
  }
}

async function exchange(start,end,x,horizontal,vertical) {
  const source=fixture(start,end,x), raw=readCuts(source)
  let doc=await open(source)
  async function inspect() {
    const entities=doc.listEntities().toSorted(byHandle)
    assert.deepEqual(entities.map(e=>[e.handle,e.type]),identities)
    const ids=entities.map(e=>e.id)
    const {graph}=await previewAlgebraicNetwork(doc,{ids,expectedRevision:doc.revision})
    const g=JSON.parse(JSON.stringify(graph))
    check(raw,g,horizontal,vertical)
    return g
  }
  await inspect()
  let graph
  for (let round=0;round<2;round++) {
    doc=await sdk.readDocument(doc.serialize(),{format:'KJD'})
    await inspect()
    for (const version of ['R12','2018']) {
      const text=String(version==='R12'?await legacy.write(doc,{version}):
        await sdk.writeDocument(doc,{format:'DXF',version}))
      assert.match(text,version==='R12'?/\$ACADVER\s+1\s+AC1009\b/:/\$ACADVER\s+1\s+AC1032\b/)
      assert.deepEqual(readCuts(text),raw)
      doc=await open(text)
      graph=await inspect()
    }
  }
  return {raw,graph}
}

// On the first-quadrant arc the y=3/2 root is at 30°, x=3/2 at 60°.
// Moving the start down or the end up brings the root into the open arc.
for (const [start,h] of [[30-ulp30,'cross'],[30,'tip'],[30+ulp30,'miss']]) {
  test(`radius 3 from ${start}° through two KJD/R12/2018 cycles distinguishes 60° ± 1 ULP`,async()=>{
    const below=await exchange(start,60-ulp60,1.5,h,'miss')
    const exact=await exchange(start,60,1.5,h,'tip')
    await exchange(start,60+ulp60,1.5,h,'cross')
    assert.equal(below.raw[0].endAngle,exact.raw[0].endAngle)
    assert.throws(()=>auditNetwork(exact.raw,below.graph),/degree source mismatch/)
    if (start===30-ulp30) {
      const original=readCuts(fixture(30,60,1.5))
      assert.equal(original[0].startAngle,exact.raw[0].startAngle)
      assert.throws(()=>auditNetwork(original,exact.graph),/degree source mismatch/)
    }
  })
}

// For 1 < x < 3/2, a=acos(x/3) is between 60° and 72°. cos(10a)
// increases through sqrt(3)/2 at 69°. Compute d^10 T_10(n/d) exactly.
function side69(x) {
  assert.ok(1<x && x<1.5)
  const n=BigInt(x*2**52),d=3n<<52n
  let p=1n,q=n
  for (let i=2;i<=10;i++) [p,q]=[q,2n*n*q-d*d*p]
  assert.ok(q>0n)
  return 4n*q*q-3n*d**20n
}

test('the two adjacent vertical cuts strictly bracket the 69° tip',()=>{
  assert.ok(side69(X-ulpX)>0n && side69(X)<0n)
  // |dx/degree| = 3 sin(a) pi/180 > 2*3/180 near 69°.
  assert.ok(ulp69*6>2*ulpX*180)
})

for (const [x,at69] of [[X-ulpX,'miss'],[X,'cross'],[X+ulpX,'cross']]) {
  test(`radius 3 at x=${x} preserves the 69° ± 1 ULP cuts through two KJD/R12/2018 cycles`,async()=>{
    const below=await exchange(30,69-ulp69,x,'tip','miss')
    const exact=await exchange(30,69,x,'tip',at69)
    const above=await exchange(30,69+ulp69,x,'tip','cross')
    assert.throws(()=>auditNetwork(exact.raw,above.graph),/degree source mismatch/)
    if (x===X+ulpX) {
      // The same two contacts and route lengths can hide a shifted line.
      const original=readCuts(fixture(30,69,X))
      assert.throws(()=>auditNetwork(original,exact.graph),/segment source mismatch/)
    }
    if (at69==='cross') {
      // Restore the true endpoint and source in the disconnected graph.
      // Its walks still close, but the interior cut is now missing.
      const missed=below.graph,good=exact.graph
      assert.equal(missed.exponent,good.exponent)
      missed.sources[0]=exact.raw[0]
      missed.points[missed.angleBounds[0].end]=good.points[good.angleBounds[0].end]
      assert.throws(()=>auditNetwork(exact.raw,missed),/missing cross-support contact/)
    }
  })
}
