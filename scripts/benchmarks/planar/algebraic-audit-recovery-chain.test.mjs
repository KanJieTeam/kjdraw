import {test} from 'node:test'
import assert from 'node:assert/strict'
import {placeChain} from './algebraic-audit-recovery-chain.mjs'
import {verifyRadius} from './algebraic-audit-recovery-radius.mjs'

const tiny=Number.MIN_VALUE,eps=Number.EPSILON
const zero=i=>i*tiny
const one=i=>1+i*(i<0?2**-53:eps)
const high=i=>Number.MAX_VALUE+i*2**971
const low=i=>-high(-i)
const edge=([from,to])=>({from,to})
const ids=n=>Array.from({length:n},(_,i)=>i)

// Use the known spacings of the fixtures. Map identifies both signed zeros.
function axis(value,r) {
  const offsets=new Map()
  for (let i=-r;i<=r;i++) if (Number.isFinite(value(i))) offsets.set(value(i),i)
  return offsets
}

// For |k| <= eps the largest absolute slope relative to the chord is
// 2|k|/(1-k²) < 1/2. Hence x ± 2y and 2x ± y are strictly monotone on
// every horizontal or vertical chord's arc, for either sign, and on lines.
// Ordered projection intervals can only meet at endpoints. Compare exact
// local differences before scaling so even a MAX/MIN pair keeps both axes.
function separated([p,q],[s,t]) {
  for (const [a,b] of [[1,2],[1,-2],[2,1],[2,-1]]) {
    const le=([x,y],[u,v])=>a*(x-u)<=b*(v-y)
    if (le(p,s) && le(p,t) && le(q,s) && le(q,t) ||
        le(s,p) && le(s,q) && le(t,p) && le(t,q)) return true
  }
  return false
}

function checkPath(edges,points,bulges) {
  const spans=edges.map(({from,to},i)=>{
    const p=points[from],q=points[to]
    assert.ok(Math.abs(bulges[i])<=eps)
    assert.notEqual(p[0]===q[0],p[1]===q[1])
    return [p,q]
  })
  // An injective simple path has one face and no choice of cyclic order.
  for (let i=0;i<spans.length;i++) for (let j=0;j<i;j++)
    assert.ok(separated(spans[i],spans[j]),'unseparated edges '+i+' and '+j)
}

function check(edges,bulges,x,y,r) {
  const n=edges.length+1,vertices=ids(n).reverse()
  const points=vertices.map(i=>[x(0) || (i%2?-0:0),y(0) || (i%2?0:-0)])
  const graph={edges,points:ids(n)},base={points,bulges}
  const before=structuredClone({graph,base})
  const images=placeChain(graph,base)
  assert.deepEqual({graph,base},before)
  assert.equal(images?.length,n)

  // All homes coincide. The first rectangle with n finite sites is optimal.
  const xs=axis(x,r),ys=axis(y,r),smaller=axis(x,r-1).size*axis(y,r-1).size
  assert.ok(smaller<n && n<=xs.size*ys.size)
  const occupied=new Set()
  let peak=0
  for (const [u,v] of images) {
    assert.ok(xs.has(u) && ys.has(v))
    const i=xs.get(u),j=ys.get(v)
    occupied.add(i+','+j)
    peak=Math.max(peak,Math.abs(i),Math.abs(j))
  }
  assert.equal(occupied.size,n)
  assert.equal(peak,r)
  assert.deepEqual(verifyRadius(points,images,vertices),{lower:r,upper:r})
  assert.deepEqual(verifyRadius(points,images,vertices.slice(0,smaller)),{lower:r-1,upper:r})
  checkPath(edges,images,bulges)
}

test('shuffled path with reversed atoms, shared uses and signed tiny arcs fits two steps',()=>{
  // 6 -> 2 -> 10 -> 0 -> 7 -> 9 -> 4 -> 1 -> 11 -> 8 -> 3 -> 5
  const pairs=[[9,7],[2,6],[3,5],[11,1],[0,7],[9,4],[8,3],[10,2],[8,11],[1,4],[10,0]]
  const turns=[eps,0,-tiny,-eps,tiny,0,eps,-eps,0,tiny,-tiny]
  for (const reverse of [false,true]) {
    const edges=pairs.map(([a,b])=>edge(reverse?[b,a]:[a,b]))
    edges[0].uses=[{source:0,reverse},{source:11,reverse:!reverse}]
    for (const sign of [-1,0,1]) {
      const bulges=turns.map(k=>k && sign?sign*k:0)
      check(edges,bulges,one,i=>-one(-i),2)
    }
  }
})

for (const [name,x,y] of [
  ['signed zero',zero,zero],
  ['crossing zero',i=>zero(i-1),i=>zero(i+1)],
  ['normal boundary',i=>2**-1022+zero(i),zero],
  ['positive limit',high,zero],
  ['negative limit',zero,low],
  ['opposite finite limits',low,high],
  ['one step inside both limits',i=>high(i-1),i=>low(i+1)]
]) test('first and last chain lengths at each capacity near '+name,()=>{
  // Radius three is a wider control, outside the two-step budget.
  const capacity=d=>axis(x,d).size*axis(y,d).size
  for (const r of [1,2,3]) {
    for (const n of [capacity(r-1)+1,capacity(r)]) {
      const edges=ids(n-1).map(i=>edge(i%2?[i+1,i]:[i,i+1])).reverse()
      check(edges,edges.map((_,i)=>[eps,-eps,0,tiny,-tiny][i%5]),x,y,r)
    }
  }
})

test('a reversed 129-vertex path exceeds the 11 by 11 square and fits at radius six',()=>{
  const edges=ids(128).map(i=>edge([i+1,i]))
  check(edges,edges.map((_,i)=>i%2?eps:-eps),one,one,6)
})

test('a capacity-optimal assignment alone can cross the middle of a straight atom',()=>{
  const images=[[-tiny,0],[tiny,0],[tiny,-tiny],[0,-tiny],[0,tiny]]
  assert.deepEqual(verifyRadius(Array(5).fill([0,0]),images,ids(5)),{lower:1,upper:1})
  assert.equal(separated(images.slice(0,2),images.slice(3)),false)
})

test('two disjoint links use four distinct sites without introducing a bridge',()=>{
  const edges=[[0,1],[2,3]].map(edge),bulges=[0,0]
  const base={points:Array(4).fill([0,0]),bulges}
  const points=placeChain({edges},base)
  assert.equal(points.length,4)
  assert.equal(new Set(points.map(p=>p.join())).size,4)
  assert.deepEqual(verifyRadius(base.points,points,ids(4)),{lower:1,upper:1})
  checkPath(edges,points,bulges)
})

test('reject loops, parallel links, branches, detached cycles and invalid endpoints',()=>{
  function reject(n,pairs) {
    const edges=pairs.map(edge)
    const base={points:Array(n).fill([0,0]),bulges:edges.map(()=>0)}
    assert.equal(placeChain({edges},base),null,JSON.stringify(pairs))
  }
  reject(1,[])
  reject(2,[[1,1]])
  reject(3,[[0,1],[0,1]])
  reject(3,[[0,1],[1,0]])
  reject(4,[[0,1],[2,1],[1,3]])
  reject(4,[[0,1],[1,2],[2,0]])
  reject(6,[[3,4],[1,0],[5,3],[1,2],[4,5]])
  reject(5,[[0,1],[2,3]]) // isolated vertex
  reject(3,[[0,1],[1,2],[2,0]])
  for (const bad of [-1,2,0.5,'1',NaN,Infinity,null,undefined]) {
    reject(2,[[0,bad]])
    reject(2,[[bad,0]])
  }
})

test('reject mismatched sizes, distinct homes and out-of-domain bulges',()=>{
  const graph={edges:[edge([0,1])]},base={points:[[0,0],[0,0]],bulges:[0]}
  for (const bad of [null,{},{edges:[null]},{...graph,points:[0]}])
    assert.equal(placeChain(bad,base),null)
  for (const p of [null,[0],[0,0,0],[tiny,0],[0,-tiny],[NaN,0],[0,Infinity]])
    assert.equal(placeChain(graph,{...base,points:[[0,0],p]}),null)
  for (const p of [[Infinity,0],[0,-Infinity],['0',0]])
    assert.equal(placeChain(graph,{...base,points:[p,p]}),null)
  for (const k of [eps+eps**2,-eps-eps**2,1,NaN,Infinity,'0',null])
    assert.equal(placeChain(graph,{...base,bulges:[k]}),null)
  for (const bad of [null,{},{...base,bulges:[]},{...base,bulges:[0,0]}])
    assert.equal(placeChain(graph,bad),null)
})
