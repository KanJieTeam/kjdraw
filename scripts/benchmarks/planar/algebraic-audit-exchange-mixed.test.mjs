import assert from 'node:assert/strict'
import test from 'node:test'
import {createDXFFileAdapter,createKJDrawSDK,previewAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditExchange} from './algebraic-audit-exchange.mjs'
import {readExchangeTags} from './algebraic-audit-exchange-tags.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'

const sdk=createKJDrawSDK()
const open=text=>sdk.readDocument(text,{format:'DXF'})
const byHandle=(a,b)=>Number(BigInt('0x'+a.handle)-BigInt('0x'+b.handle))
const dxf=(...rows)=>[0,'SECTION',2,'ENTITIES',
  ...rows.flatMap(([type,handle,...tags])=>[0,type,5,handle,8,0,...tags]),
  0,'ENDSEC',0,'EOF',''].join('\n')
const circle=(x,y,radius)=>({center:[x,y,0],radius,clockwise:false})
const arc=(x,y,r,s,t)=>({...circle(x,y,r),startAngleDegrees:s,endAngleDegrees:t,
  startAngle:s*Math.PI/180,endAngle:t*Math.PI/180})

// Write the source out of order. Each expected row gives a handle, type,
// original raw input and piece count. The rows follow numeric handle order.
function tangent(x,y) {
  // The radii (3,4) and (-6,-8) meet the line of direction (4,-3)
  // at (x,y). All three pairs touch there, away from either circle seam.
  return {
    text:dxf(
      ['CIRCLE','100A',10,x+6,20,y+8,40,10],
      ['LINE','FA',10,x-4,20,y+3,11,x+4,21,y-3],
      ['ARC','100',10,x-3,20,y-4,40,5,50,30,51,69]),
    rows:[
      ['FA','LINE',[x-4,y+3,0,x+4,y-3],2],
      ['100','ARC',arc(x-3,y-4,5,30,69),2],
      ['100A','CIRCLE',circle(x+6,y+8,10),3],
    ],
    counts:{vertices:7,edges:7,supports:3,contacts:3,tangencies:3,faces:2},
  }
}

function coincident(x,y) {
  // Two circles share the six cuts 0,30,69,150,180,330. The two arcs
  // cover 2 and 3 of those intervals. Both chord directions meet the
  // circle at x +/- sqrt(3), exactly the 30 and 150 degree tips.
  return {
    text:dxf(
      ['ARC','2F0',10,x,20,y,40,2,50,330,51,69],
      ['CIRCLE','100A',10,x,20,y,40,2],
      ['LINE','1AB',10,x+3,20,y+1,11,x-3,21,y+1],
      ['ARC','100',10,x,20,y,40,2,50,30,51,150],
      ['LINE','FA',10,x-3,20,y+1,11,x+3,21,y+1],
      ['CIRCLE','FF',10,x,20,y,40,2]),
    rows:[
      ['FA','LINE',[x-3,y+1,0,x+3,y+1],3],
      ['FF','CIRCLE',circle(x,y,2),6],
      ['100','ARC',arc(x,y,2,30,150),2],
      ['1AB','LINE',[x+3,y+1,0,x-3,y+1],3],
      ['2F0','ARC',arc(x,y,2,330,69),3],
      ['100A','CIRCLE',circle(x,y,2),6],
    ],
    counts:{vertices:8,edges:9,supports:2,contacts:2,tangencies:0,faces:3},
  }
}

function secant(x,y) {
  // The line cuts the circle at y +/- sqrt(3). Only the upper root
  // also cuts the arcs. Their distinct starts round to the same radians.
  return {
    text:dxf(
      ['ARC','100A',10,x,20,y,40,2,50,47,51,150],
      ['CIRCLE','100',10,x+2,20,y,40,2],
      ['ARC','AF',10,x,20,y,40,2,50,47.00000000000001,51,150],
      ['LINE','F1',10,x+1,20,y-2,11,x+1,21,y+2]),
    rows:[
      ['AF','ARC',arc(x,y,2,47.00000000000001,150),2],
      ['F1','LINE',[x+1,y-2,0,x+1,y+2],3],
      ['100','CIRCLE',circle(x+2,y,2),4],
      ['100A','ARC',arc(x,y,2,47,150),3],
    ],
    counts:{vertices:9,edges:10,supports:3,contacts:4,tangencies:0,faces:3},
  }
}

async function check(doc,{rows,counts},stage) {
  const entities=doc.listEntities().toSorted(byHandle)
  assert.deepEqual(entities.map(e=>[e.handle,e.type]),rows.map(([h,t])=>[h,t]),stage)
  const ids=entities.map(e=>e.id)
  const preview=await previewAlgebraicNetwork(doc,{ids,expectedRevision:doc.revision})
  const graph=JSON.parse(JSON.stringify(preview.graph))
  const audit=auditNetwork(rows.map(row=>row[2]),graph)
  const {vertices,edges,supports,contacts,tangencies,topology:{faces,components}}=audit
  assert.deepEqual({vertices,edges,supports,contacts,tangencies,faces},counts,stage)
  assert.equal(components,1,stage)
  const pieces=rows.map(row=>row[3])
  assert.deepEqual(audit.correspondence.routes.map(r=>r.path.length),pieces,stage)
  assert.equal(audit.uses,pieces.reduce((a,b)=>a+b,0),stage)
  return graph
}

for (const fixture of [tangent,coincident,secant]) for (const [x,y] of [[0,0],[2**28,-(2**29)]]) {
  test(`mixed ${fixture.name} at (${x},${y}) through DXF, KJD, R12 and 2018`,async()=>{
    const input=fixture(x,y)
    assert.deepEqual(readExchangeTags(input.text),input.rows.map(([handle,type,raw])=>({handle,type,raw})))
    let doc=await open(input.text)
    await check(doc,input,'source')
    doc=await sdk.readDocument(doc.serialize(),{format:'KJD'})
    await check(doc,input,'KJD')
    for (const version of ['R12','2018']) {
      const text=String(version==='R12'?await createDXFFileAdapter().write(doc,{version}):
        await sdk.writeDocument(doc,{format:'DXF',version}))
      assert.match(text,version==='R12'?/\$ACADVER\s+1\s+AC1009\b/:/\$ACADVER\s+1\s+AC1032\b/)
      doc=await open(text)
      const graph=await check(doc,input,version)
      auditExchange(input.text,text,graph)
    }
  })
}
