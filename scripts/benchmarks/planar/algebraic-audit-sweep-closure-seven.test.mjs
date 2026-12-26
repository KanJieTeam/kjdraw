import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

const id='angle/random/270'
const {raw:rows}=Array.from(mixedAngleCases(271)).find(c=>c.id===id)
const topology={vertices:24,edges:29,halfEdges:58,walks:7,faces:7,components:1}

// Exact vertex ranks in CCW order on each support. The first two input
// arcs meet at 5. The rim crosses the open strands at 2, 6, 9, 11 and 17.
const strands=[
  [1,6,9,11,17,21,2,1],
  [18,6,4,3,5,12,19,20],
  [8,12,13,11,10,7],
  [14,2,0,4,9,10,15],
  [16,17,19,23,22]
]
const exterior=[3,4,0,2,21,17,19,20,19,23,22,23,19,12,8,12,5]
const shells=[
  [18,6,9,10,7,10,15,10,11,17,16,17,21,2,14,2,1,6],
  [6,4,9],[4,6,1,2,0],[4,3,5,12,13,11,9],[12,19,17,11,13],[11,10,9]
]
const rotate=(a,i)=>a.slice(i).concat(a.slice(0,i))
const det=([x,y],[u,v])=>x*v-y*u
const at=(edges,h)=>edges[h>>1][h%2?'to':'from']

// Scale by a common power of two before any differences or products.
function grid(values) {
  let bits=0
  for (let x of values) {
    assert.ok(Number.isFinite(x))
    let n=0
    while (!Number.isInteger(x)) { x*=2; n++ }
    bits=Math.max(bits,n)
  }
  return x=>{
    let n=bits
    while (!Number.isInteger(x)) { x*=2; n-- }
    return BigInt(x)<<BigInt(n)
  }
}

function inspect({edges,walks},{candidate:{points,bulges},path,labels}) {
  assert.equal(edges.length,topology.edges)
  assert.equal(bulges.length,edges.length)
  assert.equal(points.length,topology.vertices)
  const lift=grid(points.flat()),unit=grid(bulges),q=unit(1)
  const xy=points.map(([x,y])=>[lift(x),lift(y),1n])
  assert.equal(new Set(xy.map(p=>p.join())).size,topology.vertices)
  const rays=[],fans=xy.map(()=>[]),arcs=[],used=new Set()
  const routes=strands.map(row=>row.slice(1).map((b,i)=>{
    const a=row[i]
    const j=edges.findIndex(e=>e.from===a && e.to===b || e.to===a && e.from===b)
    assert.ok(j>=0 && !used.has(j))
    used.add(j)
    const h=2*j+Number(edges[j].to===a)
    const p=unit(bulges[j])*(h%2?-1n:1n)
    assert.ok(p>0n)
    const c=q*q-p*p,s=2n*p*q
    const [x,y]=xy[a],[u,v]=xy[b],dx=u-x,dy=v-y
    rays[h]=[c*dx+s*dy,c*dy-s*dx]
    rays[h^1]=[-c*dx+s*dy,-c*dy-s*dx]
    fans[a].push(h)
    fans[b].push(h^1)
    arcs[j]={h,a:xy[a],b:xy[b],c,s,w:q*q+p*p}
    return h
  }))
  assert.equal(used.size,topology.edges)
  assert.deepEqual(path,rotate(routes[0],routes[0].indexOf(path[0])))

  // Determine the signed classes from the strands, then independently
  // test every pair of outgoing binary64 tangents, including crossings.
  const expected=rays.map((_,h)=>h+1)
  for (const [i,route] of routes.entries()) for (const [j,h] of route.entries()) {
    if (i && !j) continue
    const k=route.at(j-1)^1
    expected[Math.max(h,k)]=-Math.min(h,k)-1
  }
  assert.deepEqual(labels,expected)
  for (const fan of fans) for (const h of fan) for (const k of fan) if (h<k) {
    const opposite=labels[h]===-labels[k]
    assert.equal(det(rays[h],rays[k])===0n,opposite,'tangent partition')
    if (opposite) {
      const [x,y]=rays[h],[u,v]=rays[k]
      assert.ok(x*u+y*v<0n)
    }
  }
  for (const walk of walks) for (const [i,h] of walk.entries()) {
    const k=walk.at(i-1)^1,v=at(edges,h)
    assert.equal(at(edges,k),v)
    // At a four-way crossing the next ray on the left face is the
    // unique clockwise neighbor of the incoming edge's reverse.
    if (fans[v].length===4) assert.ok(det(rays[k],rays[h])<0n)
  }
  return {routes,arcs,rays}
}

// Enclose each arc in four rational quadratic Bezier control triangles.
// Evaluate the symmetric bilinear form at i/4,j/4 in homogeneous coordinates.
// Diagonal values are points on the arc. Consecutive indices give controls.
function triangles({a,b,c,s,w}) {
  const [x,y]=a,[u,v]=b
  const m=[c*(x+u)+s*(v-y),c*(y+v)-s*(u-x),2n*c]
  const blend=(i,j)=>a.map((z,k)=>2n*w*((4n-i)*(4n-j)*z+i*j*b[k])+
    ((4n-i)*j+(4n-j)*i)*m[k])
  const ends=[a,blend(1n,1n),blend(2n,2n),blend(3n,3n),b]
  return [0n,1n,2n,3n].map((i,j)=>[ends[j],blend(i,i+1n),ends[j+1]])
}

function side([x,y,w],[u,v,t],[a,b,r]) {
  return (u*w-x*t)*(b*w-y*r)-(v*w-y*t)*(a*w-x*r)
}

// Object identity allows only a prescribed shared endpoint on the
// separating line. A new contact, even at a subdivision, cannot pass.
function separates(left,right) {
  return left.some((a,i)=>{
    const b=left.at(i-1)
    return right.every(p=>p===a || p===b || side(b,a,p)<0n)
  })
}

function embedding({edges,walks,faces},arcs) {
  assert.equal(walks.length,topology.walks)
  assert.equal(faces.length,topology.faces)
  assert.deepEqual(walks.flat().sort((a,b)=>a-b),Array.from({length:topology.halfEdges},(_,i)=>i))
  const pieces=arcs.map(triangles),all=pieces.flat()
  for (const [i,t] of all.entries()) {
    assert.ok(t.every(p=>p[2]>0n) && side(...t)>0n)
    for (let j=0;j<i;j++) assert.ok(separates(t,all[j]) || separates(all[j],t),
      `unseparated arc pieces ${i},${j}`)
  }
  // Disjoint control triangles allow replacing each piece by its chord.
  // Exact signed polygon area distinguishes the single exterior walk.
  const key=row=>rotate(row,row.indexOf(Math.min(...row))).join()
  function boundary(w,outer) {
    let num=0n,den=1n
    for (const h of walks[w]) for (const [a,,b] of pieces[h>>1]) {
      const d=a[2]*b[2],sign=h===arcs[h>>1].h?1n:-1n
      num=num*d+sign*den*det(a,b)
      den*=d
    }
    assert.ok(outer?num<0n:num>0n)
    return key(walks[w].map(h=>at(edges,h)))
  }
  const inside=[],outside=[]
  for (const {shell,holes} of faces) {
    if (shell===null) {
      assert.equal(holes.length,1)
      outside.push(boundary(holes[0],true))
    } else {
      assert.deepEqual(holes,[])
      inside.push(boundary(shell,false))
    }
  }
  assert.deepEqual(outside,[key(exterior)])
  assert.deepEqual(inside.sort(),shells.map(key).sort())
}

// Signed power relative to the supporting circle, multiplied by s > 0.
function power({a:[x,y],b:[u,v],s,c},[X,Y]) {
  return s*((X-x)*(X-u)+(Y-y)*(Y-v))-c*((u-x)*(Y-y)-(v-y)*(X-x))
}

function flip(a) {
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}
function step(x,delta) {
  const value=Float64Array.of(x)
  new BigUint64Array(value.buffer)[0]+=delta
  return value[0]
}

const perturbed=delta=>rows.map((a,i)=>i?a:{...a,startAngle:step(a.startAngle,delta)})
const cases=[
  ['original',rows],['reversed',rows.toReversed().map(flip)],
  ['start -1 ULP',perturbed(-1n)],['start +1 ULP',perturbed(1n)]
]
for (const [variant,raw] of cases) {
  test(`${id} crossing seven-arc closure (${variant})`,async()=>{
    const graph=await computeAlgebraicNetwork(structuredClone(raw))
    const proof=auditSweep(raw,graph)
    assert.equal(proof?.result.status,'constructed')
    assert.equal(proof.result.size,7)
    assert.deepEqual(proof.result.topology,topology)
    const {arcs,routes}=inspect(graph,proof)
    embedding(graph,arcs)
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    assert.deepEqual(replay(proof),proof)
    if (raw!==rows) return

    const reversed={...proof,path:proof.path.toReversed().map(h=>h^1)}
    assert.deepEqual(replay(reversed),reversed)
    const damage=(change,reason)=>{
      const bad=structuredClone(proof)
      change(bad)
      assert.throws(()=>replay(bad),reason)
    }
    const [rim,first,second,third,last]=routes
    // One ULP on each rim arc and on all four transverse strands.
    for (const h of [...rim,first[1],second[3],third[3],last[1]]) {
      damage(p=>{
        const k=p.candidate.bulges,j=h>>1
        k[j]=step(k[j],1n)
        assert.throws(()=>inspect(graph,p),/tangent partition/)
      },/tangent label mismatch after/)
    }
    damage(p=>{
      const point=p.candidate.points[9]
      point[0]=step(point[0],-1n)
      assert.throws(()=>inspect(graph,p),/tangent partition/)
    },/tangent label mismatch after/)

    // Dilate the terminal arc about crossing 17. Every tangent class
    // and local rotation survives, but the tip now pierces the rim.
    damage(p=>{
      const xy=p.candidate.points
      xy[16]=xy[17].map((x,i)=>x+32*(xy[16][i]-x))
      const {arcs,rays}=inspect(graph,p)
      const tip=arcs[last[0]>>1],side=arcs[rim[4]>>1]
      // From 17 each arc enters the other disk and finishes outside.
      // Both must contain the unique second intersection of the circles.
      assert.ok(det(rays[side.h],rays[tip.h^1])>0n)
      assert.ok(power(side,tip.a)>0n && power(tip,side.b)>0n)
    },error=>{
      assert.equal(error.message,'rounded non-vertex contact')
      assert.deepEqual(new Set(error.witness.edges),new Set([last[0]>>1,rim[4]>>1]))
      return true
    })

    damage(p=>{ p.path[2]^=1 },/broken smooth cycle/)
    damage(p=>{ p.labels[last[1]]*=-1 },/tangent label mismatch before/)
    damage(p=>{ p.result.topology.faces-- },/sweep evidence mismatch/)
    damage(p=>{ p.result.drift.upper.exponent-- },/sweep evidence mismatch/)
  })
}
