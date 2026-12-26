import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from './algebraic-network-check.mjs'
import assert from 'node:assert/strict'
const arc=(startAngle,endAngle,clockwise=false,x=0,y=0,radius=1)=>({center:[x,y,0],radius,startAngle,endAngle,clockwise})
const net=raw=>computeAlgebraicNetwork(raw.map(s=>Array.isArray(s)?{start:[s[0],s[1],0],end:[s[3],s[4],0],bulge:s[2]}:s))
let count=0,negative=0
async function verify(raw,expected){
  const g=JSON.parse(JSON.stringify(await net(raw)))
  checkNetwork(raw,g)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],expected,JSON.stringify(raw))
  count++
  return g
}
function proxyAt(g,k){
  const u=1n<<BigInt(k), den=u*u+1n
  const p=g.points[g.angleBounds[0].start]
  assert.equal(p.u,'0')
  assert.equal(p.v,'0')
  const d=BigInt(p.w)<<BigInt(-g.exponent)
  assert.equal(BigInt(p.x)*den,(u*u-1n)*d)
  assert.equal(BigInt(p.y)*den,2n*u*d)
}
test('angular tip collisions, one-ulp gaps, simultaneous contacts and forged junctions',async()=>{
  const {PI}=Math
  // Two differently supported circles with independently identical 96-bit
  // rational start proxies. The contact x+t*y=1 is strictly BEFORE both
  // true starts since atan(t)<t and binary64 tau<2*pi. A second contact
  // (1,0) is outside the smaller arc. Clockwise start spans include the
  // proxy contact, while counterclockwise ones exclude it.
  for (let k=44;k<=52;k++) {
    const t=2**-k
    for (const cw of [false,true]){
      const a=arc(2*t,cw?0:PI/4,cw)
      const b=arc(PI/2+2*t,cw?PI/2:3*PI/4,cw,1,t,t)
      for(const z of [a,b]) proxyAt(await verify([z],[2,1,1,1]),k)
      for(const raw of [[a,b],[b,a]]){
        const g=await verify(raw,cw?[5,4,1,1]:[4,2,2,1])
        assert.ok(g.angleBounds.every(e=>e.bits>96))
        assert.notEqual(g.angleBounds[0].start,g.angleBounds[1].start)
        // Forge the graph a naive merge of the 96-bit start proxies would
        // create. It has valid degree, walk and Euler counts for a V-shaped
        // tree, but the true tips lie strictly beyond the support contact.
        if (!cw) {
          const u=1n<<BigInt(k)
          const p={x:String((u*u-1n)*u),y:String(2n*u*u),u:'0',v:'0',r:'0',w:String(u*u+1n)}
          assert.equal(g.exponent,-k)
          const forged={...g, points:[...g.angleBounds.map(e=>g.points[e.end]),p],
            edges:[0,1].map(i=>({from:2,to:i,uses:[{source:i,half:1,reverse:false}]})),
            walks:[[0,1,2,3]],faces:[{shell:null,holes:[0]}],
            angleBounds:g.angleBounds.map((b,i)=>({...b,start:2,end:i,bits:96}))}
          assert.throws(()=>checkNetwork(raw,forged),/angular proxy crossed contact/)
          negative++
        }
      }
    }
  }
  for (const a of [2**-48,2**-128,2**-255,2**-512,2**-1022,Number.MIN_VALUE]){
    const b=a+Math.max(Number.MIN_VALUE,a*Number.EPSILON)
    for (const s of [-1,1]){
      const A=(x,y)=>arc(s*x,s*y,s<0)
      await verify([A(0,a),A(b,PI/4)],[4,2,2,1])
      await verify([A(0,a),A(a,PI/4)],[3,2,1,1])
      const g=await verify([A(0,b),A(a,PI/4)],[4,3,1,1])
      assert.equal(g.edges.filter(e=>e.uses.length===2).length,1)
      await verify([A(a,b)],[2,1,1,1])
    }
  }
  for(const shift of [0,2**-53,-(2**-52)]) {
    const rows=[[0,0,0,1,2],[0,1,0,1,0],[0,-1+shift,0,1,4]]
    for (const order of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]){
      for (let mask=0; mask<8;mask++){
        const raw=order.map(i=>{const [x,y,k,u,v]=rows[i];return mask&(1<<i)?[u,v,k,x,y]:rows[i]})
        await verify(raw,shift?[9,9,2,2]:[7,6,1,1])
      }
    }
  }
  assert.equal(count,264)
  assert.equal(negative,18)
})
test('narrow boxes must preserve tip order even beyond a neighboring trim',async()=>{
  for(const k of [44,48,52]){
    const t=2**-k
    const a=arc(2*t,Math.PI/4,false)
    const b=arc(0,Math.PI/4,false,1,t,t)
    // The true arcs are disjoint. The contact on b's untrimmed
    // support coincides with the first 96-bit proxy of a.
    const reverse={...a,clockwise:true,startAngle:a.endAngle,endAngle:a.startAngle}
    const away=arc(1,1.25,false)
    for(const extra of [reverse,away])for(const raw of [[a,b,extra],[extra,b,a]]){
      const g=await net(raw)
      checkNetwork(raw,g)
      assert.ok(g.angleBounds.find(x=>x.source===raw.indexOf(a)).bits>96)
      assert.equal(g.points.length,extra===reverse?4:6)
      assert.equal(g.edges.length,extra===reverse?2:3)
    }
  }
})

// The two supports intersect near the horizontal diameter, but the
// upper chain lies above the other center and the lower one below it.
test('locally refined short arcs stay disjoint across a tiny center shift',async()=>{
  for(const k of [110,145,300,980]){
    const q=[]
    for(let i=0;i<8;i++){
      const a=2**-k*(1+i/128),b=a+2**(-k-8)
      q.push(arc(a,b),arc(-b,-a,false,0,2**(-k-24)))
    }
    const g=await verify(q,[32,16,16,1])
    assert.ok(g.angleBounds.every(b=>b.bits>k))
    assert.ok(g.edges.every(e=>e.uses.length===1))
  }
})

// A distant ambiguous tip used to change the rational proxy of a
// disconnected ARC by raising a global precision floor. Compare the
// actual rational points because the shared grid exponent may change.
test('unrelated ARC tips stay fixed across batches of contact refinements',async()=>{
  const anchor=arc(.1,.2,false,-100)
  const one=await net([anchor])
  for(const kind of ['line','arc','bulge','mixed']){
    const raw=[anchor]
    for(let i=0;i<12;i++){
      const x=4*i,t=2**-48,q=2**-750
      const k=kind==='mixed'?['line','arc','bulge'][i%3]:kind
      if(k==='line'){
        // sin(q * 2π / binary64Turn) > q for this tiny q.
        raw.push(arc(q,Math.PI/4,false,x),[x,q,0,x+2,q])
      }else if(k==='arc'){
        raw.push(arc(2*t,Math.PI/4,false,x),arc(0,Math.PI/4,false,x+1,t,t))
      }else{
        raw.push(arc(2*t,Math.PI/4,false,x-1),[x,0,-1,x,2*t])
      }
    }
    const g=await verify(raw,[50,25,25,1])
    const bound=h=>h.angleBounds.find(b=>b.source===0)
    assert.equal(bound(g).bits,bound(one).bits)
    assert.ok(g.angleBounds.some(b=>b.bits>bound(one).bits))
    for(const k of ['start','end']){
      const a=one.points[bound(one)[k]],b=g.points[bound(g)[k]]
      const u=BigInt(a.w)<<BigInt(-one.exponent),v=BigInt(b.w)<<BigInt(-g.exponent)
      for(const key of ['x','y'])assert.equal(BigInt(a[key])*v,BigInt(b[key])*u)
    }
  }
})
