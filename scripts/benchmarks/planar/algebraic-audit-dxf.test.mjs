// End-to-end subjects only. Expected angles are the original DXF tags,
// independent of the SDK's payload, entity metadata and graph sources.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createDXFFileAdapter,createKJDrawSDK,previewAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'

const sdk=createKJDrawSDK()
const starts=[30,47,47.00000000000001]
const phases=starts.map(a=>[a,69])
const raw=[...starts.map(a=>({center:[0,0,0],radius:2,clockwise:false,
  startAngle:a*Math.PI/180,endAngle:69*Math.PI/180,startAngleDegrees:a,endAngleDegrees:69})),
  [0,1,0,3,1]]
function fixture(pairs) {
  return [0,'SECTION',2,'ENTITIES',
    ...pairs.flatMap(([a,b],i)=>[0,'ARC',5,100+i,8,0,10,0,20,0,30,0,40,2,50,a,51,b]),
    0,'LINE',8,0,10,0,20,1,11,3,21,1,0,'ENDSEC',0,'EOF',''].join('\n')
}
function readTags(text) {
  const lines=text.trim().split(/\r?\n/)
  assert.equal(lines.length%2,0)
  const arcs=[]
  let arc
  for (let i=0;i<lines.length;i+=2) {
    const code=Number(lines[i]),value=lines[i+1].trim()
    if (!code) {
      arc=value==='ARC'?{pair:[]}:undefined
      if (arc) arcs.push(arc)
    }
    if (arc && code===5) arc.handle=value
    if (arc && (code===50 || code===51)) {
      assert.ok(!((code-50) in arc.pair))
      arc.pair[code-50]=Number(value)
    }
  }
  arcs.sort((a,b)=>Number(a.handle)-Number(b.handle))
  assert.deepEqual(arcs.map(a=>a.handle),['100','101','102'])
  return arcs.map(a=>a.pair)
}
const open=text=>sdk.readDocument(text,{format:'DXF'})
async function graph(doc) {
  // KJD may enumerate entities in UUID order. Match by DXF handle,
  // never by angle, to keep swaps and degree collisions observable.
  const ids=['ARC','LINE'].flatMap(type=>doc.listEntities({type})
    .toSorted((a,b)=>Number(a.handle)-Number(b.handle)).map(e=>e.id))
  const result=await previewAlgebraicNetwork(doc,{ids,expectedRevision:doc.revision})
  return JSON.parse(JSON.stringify(result.graph))
}

test('DXF 30° junction and original 69° tag survive KJD and repeated DXF exchanges',async()=>{
  // A radians-to-degrees conversion loses 69. Two distinct starts also
  // have the very same radians, so recovering the phase from them fails.
  assert.notEqual(raw[0].endAngle*180/Math.PI,69)
  assert.equal(raw[1].startAngle,raw[2].startAngle)
  let doc=await open(fixture(phases))
  for (const format of ['source','KJD','R12','2018','2018']) {
    if (format==='KJD') doc=await sdk.readDocument(doc.serialize(),{format})
    else if (format!=='source') {
      // R12 is only available through the explicit legacy adapter.
      const text=String(format==='R12'?await createDXFFileAdapter().write(doc,{version:format}):
        await sdk.writeDocument(doc,{format:'DXF',version:format}))
      assert.deepEqual(readTags(text),phases)
      doc=await open(text)
    }
    const g=await graph(doc)
    const audit=auditNetwork(raw,g)
    assert.deepEqual([audit.vertices,audit.edges,audit.uses,audit.contacts],[6,5,8,1])
    const [first,second,third]=g.angleBounds
    assert.notEqual(second.start,third.start)
    assert.equal(g.edges.filter(e=>e.from===first.start || e.to===first.start).length,3)
    assert.equal(audit.angles[0].evidence.twelfth,1)
    for (const {endpoint,id,evidence} of audit.angles) if (endpoint==='end') {
      assert.equal(id,first.end)
      assert.deepEqual(evidence.turn,['23','120'])
    }
  }
})

test('export drift or merging two degrees with equal SDK radians fails the original audit',async()=>{
  for (const [i,pair] of [[0,[30,68.99999999999999]],[2,[47,69]]]) {
    const damaged=structuredClone(phases)
    damaged[i]=pair
    const g=await graph(await open(fixture(damaged)))
    assert.throws(()=>auditNetwork(raw,g),/degree source mismatch/)
  }
})
