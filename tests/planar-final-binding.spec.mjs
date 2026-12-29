import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAuditedAlgebraicNetwork as audited,computeAlgebraicNetwork as ordinary}
  from '../packages/kjdraw-sdk/src/index.js'
import {checkDirectedCover} from '../packages/kjdraw-sdk/src/geometry/network-directed.js'

test('audited networks bind normalized copies and do not freeze caller data',async()=>{
  const h=2**-96
  const input=[{center:[0,0,0],radius:1,clockwise:false,startAngle:2*h,endAngle:Math.PI/2},
    {center:[0,2*h,0],radius:1,clockwise:false,startAngle:Math.PI,endAngle:0}]
  for(const angularContacts of ['support','occupied']){
    const options={angularContacts,maxAngularBits:96}
    const start=structuredClone(input)
    const task=audited(start,options)
    start[0].center[0]=4
    start[1].endAngle=1
    start.pop()
    const {network:g}=await task
    assert.deepEqual(g,await ordinary(input,options))
    assert.equal(g.angularContacts,angularContacts==='occupied'?'occupied':undefined)
    assert.equal(g.edges.length,2)
    assert.ok(g.points.every(Object.isFrozen))
    assert.ok(g.sources.every(c=>Object.isFrozen(c.center)))
    assert.ok(g.edges.every(e=>Object.isFrozen(e)&&e.uses.every(Object.isFrozen)))
    assert.ok(g.angleBounds.every(b=>b.bits===96))
    checkDirectedCover(g,g.sources)
    for(const alter of [
      g=>g.edges[0].uses[0].source='0',
      g=>g.edges[0].from=String(g.edges[0].from),
      g=>g.angleBounds[0].start=String(g.angleBounds[0].start),
      g=>g.angleBounds[0].end=String(g.angleBounds[0].end),
      ...[0,'','-0',' 0','0x0','+0','00','1e0',true,null].map(x=>g=>g.points[0].u=x)
    ]){
      const bad=structuredClone(g)
      alter(bad)
      assert.throws(()=>checkDirectedCover(bad,bad.sources),e=>e.details?.code==='validation_failed')
    }
  }
  const {network}=await audited([],{angularContacts:'occupied'})
  assert.equal(network.angularContacts,undefined)
})

test('a published tip cannot claim a smaller denominator budget after motion verification',async()=>{
  const cuts=await import('../packages/kjdraw-sdk/src/geometry/angular-cuts.js')
  const proto=cuts.AngularCuts.prototype,original=proto.evidence
  const arc={center:[0,0,0],radius:1,clockwise:false,startAngle:2**-110,endAngle:Math.PI/2}
  for(const angularWitness of ['compact','dyadic']) {
    const {network}=await audited([arc],{angularWitness})
    assert.equal(network.angleBounds[0].bits,192)
    try {
      proto.evidence=function(...args) {
        const rows=original.apply(this,args)
        rows[0].bits=96
        return rows
      }
      await assert.rejects(audited([arc],{angularWitness}),e=>
        e.details?.code==='validation_failed' && e.details.reason==='published angular denominator')
    } finally {
      proto.evidence=original
    }
  }
})

test('wire tip budgets apply to the reduced parameter, including quadratic encodings',async()=>{
  const {network}=await audited([{center:[0,0,0],radius:1,clockwise:false,startAngle:2**-110,endAngle:Math.PI/2}])
  assert.equal(network.exponent,0)
  const D=1n<<96n
  for(const [n,q] of [[1n,D],[1n,D+1n],[2n,2n*D],[2n,D+1n],[3n,D-1n]]) {
    for(const encoded of [false,true]) {
      const g=structuredClone(network),b=g.angleBounds[0]
      b.bits=96
      const p=g.points[b.start],k=encoded?7n:0n
      Object.assign(p,{x:String(q*q-n*n-3n*k),y:String(2n*q*n+3n*k),
        u:String(k),v:String(-k),r:encoded?'9':'0',w:String(q*q+n*n)})
      if(q===D+1n)assert.throws(()=>checkDirectedCover(g,g.sources),e=>e.details?.reason==='published angular denominator')
      else checkDirectedCover(g,g.sources)
    }
  }
  const g=structuredClone(network),b=g.angleBounds[0]
  b.bits=96
  Object.assign(g.points[b.start],{x:String(D*D-2n),y:'0',u:'0',v:String(2n*D),r:'2',w:String(D*D+2n)})
  assert.throws(()=>checkDirectedCover(g,g.sources),e=>e.details?.reason==='irrational angular witness')
})
