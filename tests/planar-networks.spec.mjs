import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'
import {algebraicNetworkCases} from '../scripts/benchmarks/planar/algebraic-network-cases.mjs'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'

const api=rows=>rows.map(([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge}))
const circle=r=>[[-r,0,1,r,0],[r,0,1,-r,0]]
async function verify(raw){
  const input=api(raw), previous=structuredClone(input)
  const graph=await computeAlgebraicNetwork(input)
  assert.deepEqual(input,previous)
  assert(!Object.isFrozen(input))
  assert(Object.isFrozen(graph.faces[0].holes))
  const json=JSON.parse(JSON.stringify(graph))
  checkNetwork(raw,json)
  return json
}

test('open arc networks reconstruct overlap, bridge and same-cell witnesses',async()=>{
  let checked=0
  for(const [i,{raw,expected}] of [...algebraicNetworkCases()].entries()){
    if(i%3)continue
    const g=await verify(raw)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length-1],expected)
    checked++
  }
  assert.equal(checked,74)
})

test('source endpoints on longer segments survive with either direction',async()=>{
  const g=await verify([[0,0,0,6,0],[2,2,0,2,0],[4,0,0,4,-2],[5,0,0,1,0]])
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[8,7,1])
  assert.equal(g.edges.filter(e=>e.uses.length===2).length,3)
  for(const e of g.edges)if(e.uses.length===2)assert.notEqual(e.uses[0].reverse,e.uses[1].reverse)
})

test('vertical tree and disconnected islands are owned by the containing face',async()=>{
  const raw=[...circle(10),...circle(7),...circle(4),[0,-1,0,0,1],[8,-1,0,8,1]]
  const g=await verify(raw)
  assert.deepEqual(g.faces.map(f=>f.holes.length).sort(),[1,1,1,2])
  const tree=g.walks.findIndex(loop=>loop.length===2&&Math.floor(loop[0]/2)===6)
  assert(tree>=0)
  const parent=g.faces.find(f=>f.holes.includes(tree))
  assert(parent && parent.shell!==null)
  assert.equal(Math.floor(g.walks[parent.shell][0]/4),2)
  parent.holes=parent.holes.filter(i=>i!==tree)
  g.faces[0].holes.push(tree)
  assert.throws(()=>checkNetwork(raw,g))
})

test('4096 disjoint spans have no bounded faces in either scan direction',async()=>{
  for(const vertical of [true,false]){
    const rows=Array.from({length:4096},(_,i)=>vertical?[0,2*i,0,0,2*i+1]:[2*i,0,0,2*i+1,0])
    const g=await computeAlgebraicNetwork(api(rows))
    assert.equal(g.points.length,8192)
    assert.equal(g.edges.length,4096)
    assert.equal(g.faces.length,1)
    assert.equal(new Set(g.faces[0].holes).size,4096)
    for(const walk of g.walks)assert.deepEqual(walk,[walk[0],walk[0]^1])
  }
})

test('zero-length chords and invalid networks fail before partitioning',async()=>{
  assert.deepEqual((await verify([])).faces,[{shell:null,holes:[]}])
  for(const k of [0,-1,2])await assert.rejects(()=>computeAlgebraicNetwork(api([[1,2,k,1,2]])),
    e=>e.details?.status==='refused' && e.details.code==='invalid_input')
  await assert.rejects(()=>computeAlgebraicNetwork(api([[0,0,Infinity,1,1]])),/finite/)
  const copies=await computeAlgebraicNetwork(api(Array(4097).fill([0,0,0,1,1])))
  assert.equal(copies.edges.length,1)
  assert.equal(copies.edges[0].uses.length,4097)
  const over=Array(131073).fill({start:[0,0,0],end:[1,1,0],bulge:0})
  await assert.rejects(()=>computeAlgebraicNetwork(over),e=>e.details?.code==='unsupported_geometry')
})

test('a subnormal crossbar keeps distinct intersections beside a high-valence vertex',async()=>{
  const n=708,t=Number.MIN_VALUE
  const raw=Array.from({length:n},(_,i)=>[-1,-i,0,1,i])
  raw.splice(n>>1,0,[-1,t,0,1,t])
  const g=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(api(raw))))
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[3*n+2,4*n-1,n-1])
  // The line y=i*x crosses y=t at (t/i,t), even when t/i rounds to
  // zero in binary64. Recover the slope from the unrounded rational.
  const slopes=new Set()
  for(const p of g.points){
    const x=BigInt(p.x),y=BigInt(p.y),w=BigInt(p.w)
    assert.ok(!BigInt(p.r) || !BigInt(p.u) && !BigInt(p.v))
    if(x<=0n || (y<<BigInt(g.exponent+1074))!==w || y<x)continue
    assert.equal(y%x,0n)
    slopes.add(Number(y/x))
  }
  assert.deepEqual(slopes,new Set(Array.from({length:n-1},(_,i)=>i+1)))
  for(const {shell,holes} of g.faces.slice(1)){
    assert.equal(g.walks[shell].length,3)
    assert.equal(holes.length,0)
  }
})

test('segment parameter bounds are invariant under determinant sign and operand order',async()=>{
  for (const x of [-1,1]) for (const y of [-1,1]) for (const swap of [false,true]) {
    const lines=[[-x,0,0,2*x,0],[0,-2*y,0,0,y]]
    if(swap)lines.reverse()
    const g=await verify(lines)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[5,4,1])
    const outside=await verify(lines.map(([a,b,k,u,v])=>[a,b+3*Number(b!==0),k,u,v+3*Number(v!==0)]))
    assert.deepEqual([outside.points.length,outside.edges.length,outside.faces.length],[4,2,1])
  }
})

test('a shared line and arc endpoint does not suppress a second root',async()=>{
  for(const sign of [1,-1])for(const flip of [false,true]){
    const arc=[-1,0,sign,1,0], line=[-1,0,0,1,-2*sign]
    const g=await verify([arc,flip?[1,-2*sign,0,-1,0]:line])
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[4,4,2])
  }
})

test('interleaved lines and tiny bulges at a common origin remain one tree',async()=>{
  const n=410,raw=[]
  // Adjacent chord angles differ by more than 1/(1+n²). Each arc's
  // tangent turns by less than 4*2^-26, so the sectors are disjoint.
  for(let i=1;i<=n;i++)raw.push([0,0,2**-26,1,i],[0,0,0,-1,-i])
  const g=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(api(raw))))
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[2*n+1,2*n,1,1])
  const origin=g.points.findIndex(p=>!BigInt(p.x)&&!BigInt(p.y)&&!BigInt(p.u)&&!BigInt(p.v))
  assert.ok(origin>=0)
  for(const {from,to,uses} of g.edges){
    assert.equal(uses.length,1)
    assert.equal(uses[0].reverse?to:from,origin)
  }
  assert.equal(g.walks[0].length,4*n)
  assert.equal(new Set(g.walks[0]).size,4*n)
})
