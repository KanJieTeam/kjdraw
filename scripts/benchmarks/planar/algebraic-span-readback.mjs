// Round-trip one independently checked embedding. This is a benchmark
// representation, not a replacement for the original annotated drawing.
import assert from 'node:assert/strict'
import {createDXFFileAdapter,createKJDrawSDK,computeAlgebraicNetwork,previewAlgebraicNetwork}
  from '../../../packages/kjdraw-sdk/src/index.js'
import {binary,surd} from './algebraic-audit-geometry.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {exactFrame} from './algebraic-span-frame.mjs'
import {checkSpanTags} from './algebraic-span-tags.mjs'

const sdk=createKJDrawSDK(),adapter=createDXFFileAdapter()
const json=value=>JSON.parse(JSON.stringify(value))
const rows=(graph,{points,bulges})=>graph.edges.map(({from,to},i)=>
  [...points[from],bulges[i],...points[to]])

function inspect(doc,expected) {
  assert.equal(doc.header.units,'millimeter')
  const all=doc.listEntities().toSorted((a,b)=>Number(BigInt('0x'+a.handle)-BigInt('0x'+b.handle)))
  assert.equal(all.length,expected.length)
  for (const [i,{type,payload}] of all.entries()) {
    assert.equal(type,'LWPOLYLINE')
    assert.equal(payload.closed,false)
    assert.equal(payload.vertices.length,2)
    const [a,b]=payload.vertices
    const [x,y,bulge,u,v]=expected[i]
    assert.deepEqual(json([a.point,a.bulge,b.point,b.bulge]),[[x,y,0],bulge,[u,v,0],0])
  }
  return all.map(e=>e.id)
}

// Match the reconstructed vertex in the integer/surd representation.
// Even a difference too small for binary64 subtraction must fail.
function vertex(p,exponent,xy) {
  assert.ok(Number.isInteger(exponent) && Math.abs(exponent)<=4096)
  assert.ok(BigInt(p.w)>0n && BigInt(p.r)>=0n)
  for (const [i,k,t] of [[0,'x','u'],[1,'y','v']]) {
    const [m,e]=binary(xy[i]),scale=Math.min(e,exponent)
    const a=(BigInt(p[k])<<BigInt(exponent-scale))-BigInt(p.w)*(m<<BigInt(e-scale))
    const b=BigInt(p[t])<<BigInt(exponent-scale)
    assert.ok(!surd(a,b,BigInt(p.r)),'reopened vertex mismatch')
  }
}

// A subdivision edge has exactly one owner in this transport. Renumber
// half-edges by that owner, then compare cycles modulo start, not direction.
function layout(graph,ids) {
  const used=new Set()
  const walks=graph.walks.map(walk=>{
    const mapped=walk.map(id=>{
      assert.ok(Number.isInteger(id) && id>=0 && id<ids.length*2 && !used.has(id))
      used.add(id)
      return 2*ids[id>>1]+(id&1)
    })
    assert.ok(mapped.length)
    let start=0
    for (let i=1;i<mapped.length;i++) if (mapped[i]<mapped[start]) start=i
    return mapped.slice(start).concat(mapped.slice(0,start)).join(',')
  })
  assert.equal(used.size,2*ids.length)
  const owned=new Set()
  function key(id) {
    assert.ok(Number.isInteger(id) && walks[id] && !owned.has(id))
    owned.add(id)
    return walks[id]
  }
  const faces=graph.faces.map(({shell,holes},i)=>{
    assert.equal(shell===null,i===0)
    return (i?key(shell):'outside')+'|'+holes.map(key).sort().join('|')
  })
  assert.equal(owned.size,walks.length)
  return faces.sort()
}

export function checkSpanGraph(graph,image,restored) {
  const n=image.points.length
  assert.equal(restored.points.length,n)
  assert.equal(restored.edges.length,graph.edges.length)
  const map=new Map()
  function bind(i,j) {
    assert.ok(Number.isInteger(j) && j>=0 && j<n)
    if (map.has(i)) assert.equal(map.get(i),j,'shared vertex split')
    else {
      vertex(restored.points[j],restored.exponent,image.points[i])
      map.set(i,j)
    }
  }
  const ids=restored.edges.map(({from,to,uses})=>{
    assert.equal(uses.length,1)
    const [{source,reverse}]=uses
    assert.equal(reverse,false)
    assert.ok(Number.isInteger(source) && graph.edges[source])
    bind(graph.edges[source].from,from)
    bind(graph.edges[source].to,to)
    return source
  })
  assert.equal(new Set(ids).size,graph.edges.length)
  assert.equal(map.size,n)
  assert.equal(new Set(map.values()).size,n)
  assert.deepEqual(layout(restored,ids),layout(graph,graph.edges.map((_,i)=>i)))
}

// Keep the file in world coordinates. A local frame is used only for
// evaluating the reloaded spans when they exceed the SDK input bound.
export async function checkSpanExchange(graph,projection) {
  const image=json(projection)
  auditRoundedEmbedding(graph,image)
  const frame=exactFrame(image.points)
  assert.ok(frame,'no lossless input frame')
  const {origin,divisor,points}=frame,local={points,bulges:image.bulges}
  const expected=rows(graph,image)
  const doc=sdk.createDocument({units:'millimeter'})
  await doc.transact('Directed spans',tx=>{
    for (const [x,y,bulge,u,v] of expected) {
      tx.createEntity('LWPOLYLINE',{closed:false,vertices:[
        {point:[x,y,0],bulge},{point:[u,v,0],bulge:0},
      ]})
    }
  })
  const project=await sdk.readDocument(doc.serialize(),{format:'KJD'})
  inspect(project,expected)
  const text=await adapter.write(project,{version:'2018'})
  checkSpanTags(text,expected)
  const reopened=await adapter.read(text)
  const ids=inspect(reopened,expected)
  const direct=divisor===1 && origin.every(x=>!x)
  const input=rows(graph,local).map(([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge}))
  const rebuilt=direct && ids.length
    ? (await previewAlgebraicNetwork(reopened,{expectedRevision:reopened.revision,ids})).graph
    : await computeAlgebraicNetwork(input)
  assert.deepEqual(json(rebuilt.sources),input)
  checkSpanGraph(graph,local,json(rebuilt))
  return {spans:expected.length,bytes:Buffer.byteLength(text),origin,divisor,direct}
}
