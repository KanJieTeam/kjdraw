import assert from 'node:assert/strict'
import {test} from 'node:test'
import {pairedRings} from './algebraic-audit-sweep-rings.mjs'

// Vertex 1 is common. Optional cuts count CCW edges from 1 to the
// other common vertex, 2. Mix storage directions and put non-ring
// entries both between the rings and at the ends of the arrays.
function fixture(n,m,a,b) {
  const edges=[{from:0,to:1}]
  let next=a?3:2
  function ring(size,cut,shift) {
    const ids=Array.from({length:size},(_,i)=>i===0?1:i===cut?2:next++)
    const path=ids.map((from,j)=>{
      const to=ids[(j+1)%size],i=edges.length,flip=i%2
      edges.push(flip?{from:to,to:from}:{from,to})
      return 2*i+flip
    })
    return path.slice(shift).concat(path.slice(0,shift))
  }
  const first=ring(n,a,1)
  edges.push({from:0,to:next++})
  const second=ring(m,b,2)
  edges.push({from:1,to:next++})
  const graph={points:Array.from({length:next},(_,v)=>v),edges}
  const at=h=>edges[h>>1][h%2?'to':'from']
  const arcs=[...first,...second],vertices=new Set(arcs.map(at))
  return {graph,first,second,at,arcs,vertices,crossing:!!a}
}

// Exact binary64 numerator and power-of-two denominator. Lift all
// coordinates to units of 2^-1074 before taking any differences.
function fraction(x) {
  let q=1n
  while (!Number.isInteger(x)) {
    x*=2
    q*=2n
  }
  return [BigInt(x),q]
}
function ticks(x) {
  const [p,q]=fraction(x)
  return (p<<1074n)/q
}

const cross=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v
const lower=([x,y])=>y<0n || y===0n && x<0n

function circle(path,at,xy,bulges) {
  let center
  for (const h of path) {
    const k=bulges[h>>1]
    if (!Number.isFinite(k) || (h%2?-k:k)<=0) return null
    const [x,y]=xy[at(h)],[u,v]=xy[at(h^1)]
    // Center = midpoint + (1-k^2)/(4k) times the left chord normal.
    const [p,q]=fraction(Math.abs(k)),s=2n*p*q,c=q*q-p*p
    const X=s*(x+u)-c*(v-y),Y=s*(y+v)+c*(u-x),W=2n*s
    center??={X,Y,W}
    if (center.X*W!==X*center.W || center.Y*W!==Y*center.W) return null
  }
  const {X,Y,W}=center
  const radius=v=>[W*xy[v][0]-X,W*xy[v][1]-Y]
  const rays=path.map(h=>radius(at(h))),rr=dot(rays[0],rays[0])
  // A common center and positive sweeps alone allow multiple windings.
  let wraps=0
  for (const [j,r] of rays.entries()) {
    if (!rr || dot(r,r)!==rr) return null
    const t=rays[(j+1)%rays.length]
    if (lower(r)===lower(t)?cross(r,t)<0n:lower(r)) wraps++
  }
  return wraps===1?{radius,rr,W}:null
}

function circles({first,second,at,vertices},{points,bulges}) {
  const xy=[],seen=new Set()
  for (const v of vertices) {
    const p=points[v]
    if (!Array.isArray(p) || p.length!==2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null
    xy[v]=p.map(ticks)
    const key=xy[v].join()
    if (seen.has(key)) return null
    seen.add(key)
  }
  const a=circle(first,at,xy,bulges),b=circle(second,at,xy,bulges)
  return a && b?[a,b]:null
}

function classify(pair,image) {
  const rings=circles(pair,image)
  if (!rings) return null
  const [a,b]=rings
  // CCW tangents are the radii rotated by the same quarter turn.
  // Two distinct circles have at most two intersections.
  const u=a.radius(1),v=b.radius(1),det=cross(u,v)
  if (pair.crossing) {
    if (det*cross(a.radius(2),b.radius(2))>=0n) return null
    return det>0n?'positive crossing':'negative crossing'
  }
  if (det) return null
  if (dot(u,v)<0n) return 'external'
  const diff=a.rr*b.W*b.W-b.rr*a.W*a.W
  if (!diff) return null // coincident circles
  return diff<0n?'first inside second':'second inside first'
}

function witness(pair,expected) {
  const {graph,first,second,vertices,arcs}=pair
  const edges=new Set(arcs.map(h=>h>>1))
  for (const image of pairedRings(graph,first,second)) {
    const {points,bulges}=image
    assert.ok(Array.isArray(points) && Array.isArray(bulges))
    assert.equal(points.length,graph.points.length)
    assert.equal(bulges.length,graph.edges.length)
    for (const v of graph.points.keys()) if (!vertices.has(v)) assert.equal(points[v],undefined)
    for (const i of graph.edges.keys()) if (!edges.has(i)) assert.equal(bulges[i],undefined)
    if (classify(pair,image)===expected) return image
  }
  assert.fail('no exact binary64 witness for '+expected)
}

// Synthetic incidences from mixedAngleCases. The sign at vertex 1 is
// det(first CCW tangent, second CCW tangent). A positive sign means the
// first ring leaves the second disk there, a negative sign means it enters.
for (const [id,shape,expected] of [
  [34,[7,3],'first inside second'],
  [209,[5,3],'second inside first'],
  [39,[7,5,4,2],'positive crossing'],
  [124,[9,5,1,2],'negative crossing'],
  [353,[9,5,6,2],'positive crossing'],
  [440,[7,5,4,4],'negative crossing'],
  [463,[5,3,4,1],'positive crossing']
]) test(`paired rings from mixed angle ${id} (${expected})`,()=>{
  const pair=fixture(...shape)
  const image=witness(pair,expected)
  const {points,bulges}=image
  for (const h of pair.arcs) {
    const i=h>>1
    assert.equal(classify(pair,{points,bulges:bulges.with(i,-bulges[i])}),null)
    // Preserve the sign but increase the magnitude by one binary64 step.
    const value=Float64Array.of(bulges[i])
    const bits=new BigUint64Array(value.buffer)
    bits[0]++
    assert.equal(classify(pair,{points,bulges:bulges.with(i,value[0])}),null)
  }
  // Exchange private vertices across rings without changing any turn.
  const privateId=path=>path.map(pair.at).find(v=>v>(pair.crossing?2:1))
  const u=privateId(pair.first),v=privateId(pair.second)
  const swapped=points.with(u,points[v]).with(v,points[u])
  assert.equal(classify(pair,{points:swapped,bulges}),null)
})

test('external tangency is lost if one exact ring turns about the contact',()=>{
  const pair=fixture(5,7)
  const {points,bulges}=witness(pair,'external')
  const turned=points.slice(),[x,y]=points[1]
  for (const v of pair.second.map(pair.at)) {
    const [u,w]=points[v]
    turned[v]=[x-(w-y),y+(u-x)]
  }
  const damaged={points:turned,bulges}
  assert.ok(circles(pair,damaged))
  assert.equal(classify(pair,damaged),null)
})

test('two shared vertices on coincident circles cannot certify two crossings',()=>{
  // Each triangle closes about (0,625). After their common first
  // chord the triangles use the two remaining sweeps in opposite order.
  const pair=fixture(3,3,1,1)
  const points=[],bulges=[]
  points[1]=[0,0]
  points[2]=[600,800]
  for (const [path,tip,k] of [[pair.first,[-600,800],0.75],[pair.second,[-336,1152],0.5]]) {
    for (const h of path) {
      const v=pair.at(h)
      if (v>2) points[v]=tip
      bulges[h>>1]=(h%2?-1:1)*(v===1?0.5:v===2?k:1.25-k)
    }
  }
  const damaged={points,bulges}
  assert.ok(circles(pair,damaged))
  assert.equal(classify(pair,damaged),null)
})
