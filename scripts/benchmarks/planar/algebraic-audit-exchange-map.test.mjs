import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createDXFFileAdapter,createKJDrawSDK,previewAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditArcExport,auditExchange,replayArcExport} from './algebraic-audit-exchange.mjs'
import {readExchangeTags} from './algebraic-audit-exchange-tags.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'

const sdk=createKJDrawSDK()
const X=2420918646050615*2**-51
const arc=(a,b)=>({center:[0,0,0],radius:3,clockwise:false,
  startAngle:a*Math.PI/180,endAngle:b*Math.PI/180})
const ordered=doc=>doc.listEntities().toSorted((a,b)=>parseInt(a.handle,16)-parseInt(b.handle,16))
async function preview(doc) {
  const ids=ordered(doc).map(e=>e.id)
  const result=await previewAlgebraicNetwork(doc,{ids,expectedRevision:doc.revision})
  return JSON.parse(JSON.stringify(result.graph))
}
const read=async text=>preview(await sdk.readDocument(text,{format:'DXF'}))
function retag(text,code,value) {
  const lines=text.split(/\r?\n/)
  let arc=false
  for (let i=0;i<lines.length;i+=2) {
    if (Number(lines[i])===0) arc=lines[i+1].trim()==='ARC'
    if (arc && Number(lines[i])===code) {
      lines[i+1]=String(value)
      return lines.join('\n')
    }
  }
  assert.fail('missing synthetic ARC tag')
}
async function subject(input) {
  const doc=sdk.createDocument()
  await doc.transact('Synthetic exchange',tx=>{
    for (const row of input) {
      if (Array.isArray(row)) tx.createEntity('LINE',{start:[row[0],row[1],0],end:[row[3],row[4],0]})
      else if (row.startAngle!==undefined) tx.createEntity('ARC',{...row})
      else tx.createEntity('CIRCLE',{center:row.center,radius:row.radius})
    }
  })
  const rows=ordered(doc).map(({type,handle},i)=>({type,handle,raw:input[i]}))
  return {doc,rows,before:await preview(doc)}
}
async function write(doc,version) {
  return String(version==='R12'?await createDXFFileAdapter().write(doc,{version}):
    await sdk.writeDocument(doc,{format:'DXF',version}))
}

for (const start of [false,true]) test('69 degree radian-only '+(start?'start':'end')+
  ' is exported on the original side of the vertical cut',async()=>{
  const angle=start?arc(69,90):arc(45,69)
  const {doc,rows,before}=await subject([angle,[X,2,0,X,3]])
  const counts=g=>[g.points.length,g.edges.length]
  assert.deepEqual(counts(before),start?[5,4]:[4,2])
  for (const version of ['R12','2018']) {
    const text=await write(doc,version),after=await read(text)
    const args=[rows,text,before,after]
    const proof=auditArcExport(...args)
    assert.deepEqual(counts(after),counts(before))
    const key=start?'start':'end',field=key+'Angle'
    const d=readExchangeTags(text)[0].raw[field+'Degrees']
    const [tip]=proof.map.tips
    assert.equal(proof.map.tips.length,1)
    assert.equal(tip.endpoint,key)
    // Independent common scale for these particular binary64 inputs.
    const units=x=>BigInt(x*2**53)
    const delta=units(d)*units(2*Math.PI)-units(angle[field])*units(360)
    const whole=units(360)*units(2*Math.PI)
    const [n,q]=tip.deltaTurns.map(BigInt),[u,v]=proof.map.upper.map(BigInt)
    assert.equal(n*whole,q*delta)
    assert.equal(u*whole,21n*(delta<0n?-delta:delta)*v)
    assert.ok(u>0n && u*10n**14n<v)
    assert.deepEqual(replayArcExport(...args,structuredClone(proof)),proof)
    for (const mutate of [
      p=>p.map.upper=['0','1'],p=>p.map.tips[0].deltaTurns[0]='0',
      p=>p.map.vertices.reverse(),p=>p.map.halfEdges[0]^=1,p=>p.map.faces[0]++,
    ]) {
      const damaged=structuredClone(proof)
      mutate(damaged)
      assert.throws(()=>replayArcExport(...args,damaged),/evidence mismatch/)
    }
    // A plausible reconstruction of the nominal degree changes the
    // arrangement even though its radians equal the original exactly.
    const tag=start?50:51
    const changed=retag(text,tag,69)
    const damaged=await read(changed)
    assert.equal(readExchangeTags(changed)[0].raw[field],angle[field])
    assert.deepEqual(counts(damaged),start?[4,2]:[5,4])
    assert.throws(()=>auditArcExport(rows,changed,before,damaged),/DXF subdivision size/)
    assert.throws(()=>auditExchange(text,changed))
  }
})

test('coincident supports, duplicated routes, seams and nested shells survive renumbering',async()=>{
  const circle=r=>({center:[0,0,0],radius:r,clockwise:false})
  const {doc,rows,before}=await subject([arc(330,69),arc(330,69),circle(3),circle(8),circle(1)])
  const text=await write(doc,'2018'),after=await read(text)
  // Reverse vertex indices, stored orientation and walk starting points.
  const index=i=>after.points.length-1-i
  after.points.reverse()
  for (const edge of after.edges) {
    const oldFrom=edge.from
    edge.from=index(edge.to)
    edge.to=index(oldFrom)
    for (const use of edge.uses) use.reverse=!use.reverse
  }
  for (const bound of after.angleBounds) {
    bound.start=index(bound.start)
    bound.end=index(bound.end)
  }
  after.walks=after.walks.map(w=>[...w.slice(1),w[0]].map(h=>h^1))
  const {map}=auditArcExport(rows,text,before,after)
  assert.equal(map.faces.length,4)
  assert.equal(map.tips.length,4)
  assert.equal(new Set(map.tips.map(t=>t.id)).size,2)
  assert.equal(new Set(map.vertices).size,before.points.length)
  assert.equal(new Set(map.halfEdges).size,2*before.edges.length)
})

test('exact dyadic phases stay fixed, and an equal-size seam change is rejected',async()=>{
  const {doc,rows,before}=await subject([arc(45,90)])
  const text=await write(doc,'R12')
  const {map}=auditArcExport(rows,text,before,await read(text))
  assert.deepEqual(map.upper,['0','1'])
  assert.deepEqual(map.tips,[])
  const changed=retag(retag(text,50,225),51,270)
  const after=await read(changed)
  assert.equal(before.edges.length,after.edges.length)
  assert.throws(()=>auditArcExport(rows,changed,before,after),/seam/)
})

const fixture=(...pairs)=>[0,'SECTION',2,'ENTITIES',
  ...pairs.flatMap(([s,t],i)=>[0,'ARC',5,100+i,8,0,10,0,20,0,40,3,50,s,51,t]),
  0,'ENDSEC',0,'EOF',''].join('\n')
async function trim(text,radians,clockwise=false) {
  const doc=await sdk.readDocument(text,{format:'DXF'})
  const rows=readExchangeTags(text),[{id,payload}]=ordered(doc)
  const r=rows[0].raw
  delete r.endAngleDegrees
  r.clockwise=clockwise
  r.endAngle=radians
  await doc.transact('Edit one endpoint',tx=>tx.updateObject(id,{payload:{...payload,
    clockwise,endAngle:radians}}))
  return {doc,rows,before:await preview(doc)}
}

test('a clockwise edit swaps the two DXF tags and reverses every shared step',async()=>{
  const {doc,rows,before}=await trim(fixture([160,175],[140,155]),150*Math.PI/180,true)
  assert.ok(before.edges.some(e=>e.uses.length===2))
  for (const version of ['R12','2018']) {
    const text=await write(doc,version),after=await read(text)
    const {map}=auditArcExport(rows,text,before,after)
    assert.equal(readExchangeTags(text)[0].raw.endAngleDegrees,160)
    assert.deepEqual(map.tips.map(t=>[t.handle,t.endpoint]),[['100','end']])
    const forged=structuredClone(rows)
    forged[0].raw.startAngleDegrees=161
    assert.throws(()=>auditArcExport(forged,text,before,after),/degree tag mismatch/)
  }
})

test('a locked pair of adjacent degree tags admits no binary64 image of the edit',async()=>{
  const lo=150,step=2**-45,hi=lo+step,r=lo*Math.PI/180
  const {doc,rows,before}=await trim(fixture([140,145],[lo,170],[hi,170]),r)
  const audit=auditNetwork(rows.map(t=>t.raw),before)
  const [n,d]=audit.angles[1].evidence.turn.map(BigInt)
  const scale=1n<<45n
  // Every image in this open interval plus any integer multiple of
  // 360 has magnitude >=128, hence is on the 2^-45 grid. Both locked
  // limits and 360 lie on this grid, and the limits are consecutive.
  const left=BigInt(lo)*scale
  assert.equal(BigInt(hi/step),left+1n)
  assert.ok(left*d<n*360n*scale && n*360n*scale<(left+1n)*d)
  assert.equal(new Set(audit.angles.map(t=>t.id)).size,5)
  const original=doc.serialize()
  for (const version of ['R12','2018']) {
    await assert.rejects(write(doc,version),error=>{
      const details=(version==='R12'?error:error.cause)?.details
      return details?.status==='refused' && details.code==='precision_exhausted' &&
        details.handle===rows[0].handle
    })
    assert.deepEqual(doc.serialize(),original)
  }
})

test('radian-only tips near all non-axial twelfth turns survive 288 exports and reimports',
  {skip:process.env.KJDRAW_SLOW_ANGLE_AUDIT!=='1'},async()=>{
    const bits=new DataView(new ArrayBuffer(8))
    function step(r,i) {
      bits.setFloat64(0,r)
      bits.setBigUint64(0,bits.getBigUint64(0)+BigInt(i))
      return bits.getFloat64(0)
    }
    const units=x=>BigInt(x*2**54)
    for (const scale of [2**-12,1,2**12]) for (const d of [30,60,120,150,210,240,300,330]) {
      const k=d/30,sx=k<3||k>9?1:-1,sy=k<6?1:-1,x=scale===1?2**25:0,y=-x
      const segment=(k%2?[2*sx,1.5*sy,0,3*sx,1.5*sy]:[1.5*sx,2*sy,0,1.5*sx,3*sy])
        .map((n,j)=>j===2?0:n*scale+([0,3].includes(j)?x:y))
      for (const clockwise of [true,false]) for (const i of [-1,0,1]) {
        const endAngle=step(d*Math.PI/180,i)
        const row={center:[x,y,0],radius:3*scale,clockwise,
          startAngle:(d+(clockwise?15:-15))*Math.PI/180,endAngle}
        const {doc,rows,before}=await subject([row,segment])
        // The line hits exactly one point of the support at d/360.
        // Compare that rational turn to the actual binary64 radian
        // fraction. Never round-trip the target through degrees.
        const side=units(endAngle)*360n-units(2*Math.PI)*BigInt(d)
        assert.notEqual(side,0n)
        const hits=(side<0n)===clockwise
        assert.deepEqual([before.points.length,before.edges.length],hits?[5,4]:[4,2])
        for (const version of ['R12','2018']) {
          const text=await write(doc,version)
          const second=await sdk.readDocument(text,{format:'DXF'})
          const {map}=auditArcExport(rows,text,before,await preview(second))
          assert.ok(map.tips.some(t=>t.endpoint==='end'))
          const next=await write(second,version)
          auditExchange(text,next,await read(next))
        }
      }
    }
  })
