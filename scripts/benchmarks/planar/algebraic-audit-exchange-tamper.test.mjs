import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readExchangeTags} from './algebraic-audit-exchange-tags.mjs'
import {auditExchange} from './algebraic-audit-exchange.mjs'

const line={0:'LINE',5:'10',10:-3,20:4,11:5,21:-6}
const arc={0:'ARC',5:'000f',10:1,20:2,40:2,50:30,51:60}
const circle={0:'CIRCLE',5:'2',10:7,20:-8,40:9}
const dxf=(...rows)=>[0,'SECTION',2,'ENTITIES',...rows.flatMap(r=>Object.entries(r).flat()),
  0,'ENDSEC',0,'EOF',''].join('\n')
const rows=[line,arc,circle],source=dxf(...rows)
const raw={center:[1,2,0],radius:2,clockwise:false,startAngleDegrees:30,endAngleDegrees:60,
  startAngle:30*Math.PI/180,endAngle:60*Math.PI/180}

test('exchange preserves raw geometry across entity order, hex spelling and explicit +Z',()=>{
  const output=dxf({...circle,5:'002',40:'9.0'},{...line,30:0,31:0},
    {...arc,5:'F',30:0,50:'3e1',210:0,220:0,230:1}).replaceAll('\n','\r\n')
  const expected=[
    {handle:'2',type:'CIRCLE',raw:{center:[7,-8,0],radius:9,clockwise:false}},
    {handle:'F',type:'ARC',raw},
    {handle:'10',type:'LINE',raw:[-3,4,0,5,-6]},
  ]
  for (const text of [source,output]) assert.deepEqual(readExchangeTags(text),expected)
  auditExchange(source,output)
})

test('exchange binds each field and entity type to its handle',()=>{
  function reject(output) {
    readExchangeTags(output)
    assert.throws(()=>auditExchange(source,output),output)
  }
  for (const [i,row] of rows.entries()) {
    for (const [key,value] of Object.entries(row)) {
      if (Number(key)<10) continue
      reject(dxf(...rows.with(i,{...row,[key]:value*(1+Number.EPSILON)})))
    }
  }
  reject(dxf(line,{...arc,51:420},circle))
  reject(dxf(line,arc))
  reject(dxf(...rows,{...line,5:'11',11:6}))
  reject(dxf({...line,5:'11'},arc,circle))
  reject(dxf(line,{...circle,5:'F',10:1,20:2,40:2},circle))
})

test('adjacent hex handles at and above 2^53 retain their own arcs after reordering',()=>{
  const a={...arc,5:'20000000000000',50:19},b={...arc,5:'20000000000001'}
  assert.deepEqual(readExchangeTags(dxf(b,a)).map(t=>[t.handle,t.raw.startAngle]),
    [[a[5],19*Math.PI/180],[b[5],raw.startAngle]])
  auditExchange(dxf(a,b),dxf(b,a))
  assert.throws(()=>auditExchange(dxf(a,b),dxf({...a,5:b[5]},{...b,5:a[5]})))
})

test('invalid structure, handles, plane or numbers fail even on identical inputs',()=>{
  for (const text of [
    source.replace('ENTITIES','BLOCKS'),source.replace('0\nENDSEC\n',''),
    source.replace('0\nEOF\n',''),source.replace('0\nEOF\n',dxf({...circle,5:'B'})),
    source+'10\n',source.replace('LINE','SPLINE'),source.replace('21\n','21x\n'),
    source.replace('5\n10\n',''),source.replace('51\n60\n',''),
    source.replace('40\n9\n','40\n9\n40\n9\n'),dxf(arc,{...line,5:'F'}),dxf({...line,5:'1G'}),
    dxf({...arc,5:'000'}),dxf({...line,30:1}),dxf({...line,31:-1}),dxf({...circle,30:1}),
    dxf({...arc,30:'1e-400'}),dxf({...circle,39:1}),
    dxf({...arc,210:1,220:0,230:1}),dxf({...circle,210:0,220:0,230:-1}),
    dxf({...line,10:''}),dxf({...line,21:'-6mm'}),dxf({...arc,50:'NaN'}),
    dxf({...arc,51:'1e309'}),dxf({...arc,50:'1e308'}),dxf({...circle,40:0}),dxf({...arc,40:-2}),
  ]) {
    assert.throws(()=>readExchangeTags(text),text)
    assert.throws(()=>auditExchange(text,text),text)
  }
})

test('both original degree tags bind the exchange and graph even at identical radians',()=>{
  // Exact CCW endpoints (1 + sqrt(3), 3) and (2, 2 + sqrt(3)).
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources:[raw],
    points:[{x:'1',y:'3',w:'1',u:'1',v:'0',r:'3'},{x:'2',y:'2',w:'1',u:'0',v:'1',r:'3'}],
    angleBounds:[{source:0,bits:96,start:0,end:1,startExact:true,endExact:true}],
    edges:[{from:0,to:1,uses:[{source:0,half:1,reverse:false}]}],
    walks:[[0,1]],faces:[{shell:null,holes:[0]}]}
  const original=dxf(arc)
  auditExchange(original,original,graph)
  assert.throws(()=>auditExchange(original,original,{...graph,edges:[]}))
  for (const [code,key,d] of [[50,'startAngle',30-2**-48],[51,'endAngle',60-2**-47]]) {
    assert.notEqual(d,arc[code])
    assert.equal(d*Math.PI/180,raw[key])
    const changed=dxf({...arc,[code]:d})
    assert.deepEqual(readExchangeTags(changed)[0].raw,{...raw,[key+'Degrees']:d})
    assert.throws(()=>auditExchange(original,changed))
    assert.throws(()=>auditExchange(original,changed,graph))
    assert.throws(()=>auditExchange(changed,changed,graph))
  }
})
