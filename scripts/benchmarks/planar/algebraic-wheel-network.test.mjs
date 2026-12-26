import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {arcPairInput,checkArcPair,wheelNetworkInput,wheelNetworkCounts,checkWheelNetwork} from './algebraic-wheel-network.mjs'

const all={duplicate:true,cover:true,semis:true,circle:true,diameter:true,secant:true,far:true}
const graph=async(n,options)=>JSON.parse(JSON.stringify(
  await computeAlgebraicNetwork(wheelNetworkInput(n,options))))

test('same-support angular chains, reversed duplicates, long coverage and exact cuts',async()=>{
  for(const [n,options] of [
    [8,{}],[8,{diameter:true}],[16,{secant:true}],[16,{cover:true}],
    [16,{semis:true}],[32,{circle:true}],[32,{...all,alternate:false}],
    [128,all],[256,{duplicate:true}],[512,{}],
  ]){
    const g=await graph(n,options)
    const checked=checkWheelNetwork(n,g,options)
    assert.equal(checked.uses,g.edges.reduce((sum,e)=>sum+e.uses.length,0))
    assert.equal(checked.boundedFaces,1+Number(!!options.diameter)+Number(!!options.secant))
  }
  // Formula only. The optional full-scale runs are separate.
  assert.equal(wheelNetworkCounts(131072).uses,131072)
  assert.equal(wheelNetworkCounts(65536,{duplicate:true}).uses,131072)
  assert.equal(wheelNetworkCounts(65536,{cover:true,diameter:true,secant:true}).uses,114697)
})

test('wheel oracle rejects misattributed support, collapsed tip and incorrect cut order',async()=>{
  const n=32,g=await graph(n,all)
  checkWheelNetwork(n,g,all)
  const extra=g.edges.findIndex(e=>e.uses.length===5)
  assert.ok(extra>=0)
  const proxy=g.angleBounds.find(b=>!b.startExact).start
  for(const mutate of [
    h=>{h.sources[0].endAngle=0},
    h=>{h.points[proxy].x=String(BigInt(h.points[proxy].x)+1n)},
    h=>{h.angleBounds[0].end=h.angleBounds[0].start},
    h=>{h.angleBounds[0].source=1},
    h=>{h.angleBounds[0].startExact=false},
    h=>{h.edges[extra].uses.pop()},
    h=>{h.edges[extra].uses[0].source=h.edges[extra].uses[1].source},
    h=>{h.edges[extra].uses[0].reverse=!h.edges[extra].uses[0].reverse},
    h=>{h.edges[extra].uses.find(u=>'half' in u).half^=1},
    h=>{h.edges[extra].to=h.edges[extra].from},
    h=>{h.faces[1].shell=h.faces[2].shell},
    h=>{h.walks[h.faces[0].holes[0]].reverse()},
  ]){
    const v=structuredClone(g)
    mutate(v)
    assert.throws(()=>checkWheelNetwork(n,v,all))
  }
  for(const w of g.walks)w.push(w.shift())
  for(const e of g.edges)e.uses.reverse()
  g.angleBounds.reverse()
  checkWheelNetwork(n,g,all)
})

test('trimmed circles cross twice, touch once or miss by two grid steps',async()=>{
  for (const n of [8,32,256]) for(const mode of ['cross','near','tangent','gap']) {
    for(const far of [false,true]){
      const options={mode,far,alternate:far}
      const g=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(arcPairInput(n,options))))
      checkArcPair(n,g,options)
      const bad=structuredClone(g)
      bad.edges[0].uses[0].reverse=!bad.edges[0].uses[0].reverse
      assert.throws(()=>checkArcPair(n,bad,options))
      const shifted=structuredClone(g)
      shifted.points[0].x=String(BigInt(shifted.points[0].x)+1n)
      assert.throws(()=>checkArcPair(n,shifted,options))
    }
  }
})

// Independent half-angle enclosures. At source 18, theta=9*pi/32
// exactly under the binary64 turn convention. cos(9*pi/16)=-sin(pi/16).
function wrongPoint(g){
  const src=g.sources[18]
  const b=g.angleBounds.find(t=>t.source===18)
  const id=src.clockwise?b.end:b.start
  assert.equal(b.bits,96)
  assert.equal((src.clockwise?src.endAngle:src.startAngle)*64,9*(2*Math.PI))
  const S=1n<<180n
  function floorSqrt(u){
    let a=S
    for(;;){
      const z=(a+u/a)>>1n
      if(z>=a)return a
      a=z
    }
  }
  function half([l,h],sign){
    const [x,y]=sign>0?[S+l,S+h]:[S-h,S-l]
    return [floorSqrt(x*S/2n),floorSqrt(y*S/2n)+1n]
  }
  const c8=half(half([0n,0n],1),1)
  const s16=half(c8,-1)
  const X=half(s16,-1),Y=half(s16,1)
  // Rational stereographic rotation by tan(delta/2)=9/(16*2^93).
  const a=Y[0],d=S+X[0],u=9n,v=16n<<93n
  const m=a*v+d*u,k=d*v-a*u,x=k*k-m*m,y=2n*m*k,w=k*k+m*m
  assert.equal(x*x+y*y,w*w)
  const limit=w*(S>>93n)
  function component(z,[l,h]){
    const p=z*S-w*l,q=z*S-w*h
    assert.ok(p*q>0n&&p*p<limit*limit&&q*q<limit*limit)
    return p*p<q*q?p*p:q*q
  }
  assert.ok(component(x,X)+component(y,Y)>limit*limit)
  const scale=1n<<BigInt(-g.exponent)
  const value=(z,c)=>String(BigInt(c*Number(scale))*w+5n*z*scale)
  g.points[id]={x:value(x,src.center[0]),y:value(y,src.center[1]),u:'0',v:'0',r:'0',w:String(w)}
}

test('arc pair checks Euclidean displacement and declared endpoint precisions',async()=>{
  for(const mode of ['cross','near','tangent','gap'])for(const far of [false,true]){
    const n=64,options={mode,far}
    const g=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(arcPairInput(n,options))))
    checkArcPair(n,g,options)
    for(const mutate of [
      wrongPoint,
      h=>{h.angleBounds[0].startBits=96},
      h=>{
        const b=h.angleBounds.find(t=>!t.startExact&&!t.endExact)
        b.startBits=b.endBits=b.bits
        b.bits=6144
      },
    ]){
      const h=structuredClone(g)
      mutate(h)
      assert.throws(()=>checkArcPair(n,h,options))
    }
  }
  assert.throws(()=>arcPairInput(8.5))
  assert.throws(()=>arcPairInput(16,{alternate:'false'}))
  assert.throws(()=>arcPairInput(8,{far:'false'}))
})
