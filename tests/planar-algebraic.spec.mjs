import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicBoolean} from '../packages/kjdraw-sdk/src/index.js'
import {checkCells,checkRoots} from '../scripts/benchmarks/planar/algebraic-graph-check.mjs'
import {project} from '../scripts/benchmarks/planar/algebraic-projection.mjs'
import {algebraicContacts} from '../scripts/benchmarks/planar/algebraic-contacts.mjs'

const ring=points=>({closed:true,vertices:points.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
const disk=(x,y,r)=>[[x-r,y,1],[x+r,y,1]]
const box=(x,y,u,v)=>[[x,y,0],[u,y,0],[u,v,0],[x,v,0]]
const request=(operation,...contours)=>({operation,contours})
const api=q=>({...q,contours:q.contours.map(ring)})
async function verify(q){
  const input=api(q), before=structuredClone(input)
  const result=await computeAlgebraicBoolean(input)
  assert.deepEqual(input,before)
  assert(!Object.isFrozen(input.contours[0].vertices))
  assert(Object.isFrozen(result.sources[0].vertices))
  assert(Object.isFrozen(result.edges))
  const graph=JSON.parse(JSON.stringify(result))
  assert.deepEqual(graph,result)
  assert.deepEqual(await computeAlgebraicBoolean({...input,tolerance:1e-6}),result)
  checkCells(q,graph)
  return graph
}

test('transverse roots remain distinct in the same binary64 cell',async()=>{
  let count=0
  for(const {expected,request:q} of algebraicContacts()) {
    if(!expected.collapsedPair)continue
    const g=await verify(q)
    checkRoots(g,expected.witness)
    assert.throws(()=>project(q,g),/collapsed distinct vertices|collapsed circular edge/)
    assert.deepEqual(g.holes,[false])
    count++
  }
  assert.equal(count,60)
})

test('implicit arc cuts, full coincident supports and point contacts',async()=>{
  for(const operation of ['union','intersection','difference']){
    const a=[[-64,1023,32],[64,1023,0]]
    const b=[[-64,1023,0.75],[-496,-897,1.25],[64,1023,0]]
    const g=await verify(request(operation,a,b))
    assert.equal(g.loops.length,operation==='difference'?0:1)
    const h=await verify(request(operation,disk(0,0,2),disk(4,0,2)))
    assert.equal(h.loops.length,operation==='difference'?1:operation==='union'?2:0)
    await verify(request(operation,box(-5,-2,5,2),disk(0,0,2)))
    await verify(request(operation,box(-5,-2,5,2),box(5,-1,8,1)))
  }
  const h=await verify(request('difference',box(-5,-2,5,2),disk(0,0,2)))
  assert.deepEqual(h.holes,[false,false])
})

test('all 128 edges, large translations and rational cuts are accepted',async()=>{
  const rectangle=(x,y)=>{
    const r=[]
    for (let i=0;i<16;i++)r.push([x+i,y,0])
    for (let i=0;i<16;i++)r.push([x+16,y+i,0])
    for (let i=0;i<16;i++)r.push([x+16-i,y+16,0])
    for (let i=0;i<16;i++)r.push([x,y+16-i,0])
    return r
  }
  await verify(request('union',rectangle(99000000,0),rectangle(99000001,1)))
  await verify(request('intersection',box(0,0,3,3),[[-1,0,0],[5,1,0],[-1,2,0]]))
})

test('a valid graph for the wrong set, lost hole or reversed winding fails the independent sweep',async()=>{
  const a=disk(0,0,4),b=disk(0,0,1)
  const q=request('difference',a,b)
  const g=await verify(q)
  assert.equal(g.holes.filter(Boolean).length,1)
  const missing={...await verify(request('union',a,b)),operation:q.operation}
  assert.throws(()=>checkCells(q,missing),/incorrect Boolean cell/)
  const empty={...g,points:[],edges:[],loops:[],holes:[]}
  assert.throws(()=>checkCells(q,empty),/incorrect Boolean cell/)
  g.holes=g.holes.map(x=>!x)
  assert.throws(()=>checkCells(q,g),/wrong hole orientation/)
  g.sources[0].vertices[0].bulge=0
  assert.throws(()=>checkCells(q,g),/source mismatch/)
})

test('invalid rings and unsupported inputs cannot yield an algebraic boundary',async()=>{
  const run=a=>computeAlgebraicBoolean(api(request('union',a,disk(10,0,1))))
  await assert.rejects(()=>run([[0,0,0],[1,1,0],[0,1,0],[1,0,0]]),/self-intersection/)
  await assert.rejects(()=>run([[0,0,0],[1,1,0],[0,0,1]]),/repeated vertex/)
  // Sharing one endpoint does not rule out a second contact or overlap.
  await assert.rejects(()=>run([[-1,0,1],[1,0,0],[0,-2,0]]),/self-intersection/)
  await assert.rejects(()=>run([[0,0,0],[3,0,0],[3,3,0],[1,0,0],[0,2,0]]),/self-intersection/)
  await assert.rejects(()=>run([[0,0,0],[3,0,0],[2,0,0],[0,1,0]]),/overlap/)
  await assert.rejects(()=>run([[0,0,0],[1,0,0]]),/overlap/)
  await assert.rejects(()=>run([[0,0,NaN],[1,0,1]]),/finite/)
  const large=await run(Array.from({length:4095},(_,i)=>[i,i*i,0]))
  assert.deepEqual(large.holes,[false,false])
  assert.equal(large.edges.length,4097)
  await assert.rejects(()=>run(Array(131071).fill([0,0,0])),e=>e.details?.code==='unsupported_geometry')
  await assert.rejects(()=>computeAlgebraicBoolean({operation:'offset',distance:1,contours:[ring(disk(0,0,1))]}),/offset/)
})

test('4096 mixed edges produce 2045 independently checked caps in each frame',async()=>{
  const n=2045, scale=1n<<25n
  for (const vertical of [false,true]) for (const origin of [0,99000000]){
    const h=origin ? 0.5-2**-25 : 0.25
    const map=([x,y,k=0])=>vertical?[origin-y,x-origin,k]:[origin+x,y-origin,k]
    const a=[[0,-2],[n,-2],...Array.from({length:n},(_,i)=>[n-i,0,1]),[0,0]]
    const b=[[-1,h],[n+1,h],[n+1,3],...Array.from({length:n},(_,i)=>[n-2-i,3])]
    const q=request('intersection',a.map(map),b.map(map))
    const g=await computeAlgebraicBoolean(api(q))
    assert.equal(g.loops.length,n)
    assert.equal(g.edges.length,2*n)
    assert.equal(g.points.length,2*n)
    assert(g.holes.every(v=>!v))
    const used=new Set(), teeth=new Set()
    const height=BigInt(h*Number(scale))
    const radicand=scale*scale/4n-height*height
    for (const loop of g.loops){
      assert.equal(loop.length,2)
      const [arc,line]=loop.map(i=>g.edges[i]).sort((s,t)=>s.ring-t.ring)
      assert.equal(arc.ring,0)
      assert.equal(line.ring,1)
      assert.equal(line.index,0)
      assert(!line.reverse && !arc.reverse)
      assert.equal(arc.from,line.to)
      assert.equal(arc.to,line.from)
      assert(arc.index>=2 && arc.index<n+2)
      teeth.add(arc.index)
      const middle=BigInt(n+2-arc.index)*scale-scale/2n
      for (const [id,sign] of [[arc.from,1n],[arc.to,-1n]]){
        const p=g.points[id]
        used.add(id)
        const unit=1n<<BigInt(25+g.exponent), r=BigInt(p.r), w=BigInt(p.w)
        const x=unit*BigInt(p.x)-BigInt(origin)*scale*w
        const y=unit*BigInt(p.y)+BigInt(origin)*scale*w
        const u=unit*BigInt(p.u), v=unit*BigInt(p.v)
        const [l,k,t,s]=vertical?[y,v,-x,-u]:[x,u,y,v]
        // The independently derived roots are (middle +/- sqrt(r²-h²), h).
        const exact=(a,b)=>a*a===b*b*r && a*b<=0n
        assert(exact(t-height*w,s))
        const d=l-middle*w
        assert(exact(d*d+k*k*r-radicand*w*w,2n*d*k))
        const positive=d>=0n ? k>=0n || d*d>k*k*r : k>0n && k*k*r>d*d
        assert.equal(positive,sign>0n)
      }
    }
    assert.equal(teeth.size,n)
    assert.equal(used.size,2*n)
  }
})

test('shared vertices do not consume the new intersection budget',async()=>{
  const a=Array.from({length:2048},(_,i)=>[i,i*i,0])
  for (const operation of ['union','intersection','difference']) {
    const g=await computeAlgebraicBoolean(api(request(operation,a,a.toReversed())))
    const empty=operation==='difference'
    assert.deepEqual(g.holes,empty?[]:[false])
    assert.equal(g.points.length,empty?0:a.length)
    assert.equal(g.edges.length,empty?0:a.length)
    if (!empty) {
      assert.deepEqual(g.loops[0],a.map((_,i)=>i))
      for (const [i,e] of g.edges.entries()) {
        assert.deepEqual(e,{from:i,to:(i+1)%a.length,ring:0,index:i,reverse:false})
      }
    }
  }
  // Exactly one of the two incident edges at the endpoint owns each cut.
  const p=box(0,0,6,6), q=[[1,0,0],[3,0,0],[5,0,0],[3,3,0]]
  for (const a of [q,q.toReversed()]) for (const pair of [[p,a],[a,p]]) {
    for (const op of ['intersection','difference','union']) await verify(request(op,...pair))
  }
})
