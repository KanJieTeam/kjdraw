import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'

// Radius 3, exponent 0. The two tips are (3√3/2, 3/2) and (3/2, 3√3/2).
const point=(x,y,w=1,u=0,v=0,r=0)=>({
  x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),
})
const east=point(3,0), north=point(0,3)
const a=point(0,3,2,3,0,3), b=point(3,0,2,0,3,3)
const arc=(start,end,clockwise=false)=>({
  center:[0,0,0],radius:3,clockwise,
  startAngle:start*Math.PI/180,endAngle:end*Math.PI/180,
  startAngleDegrees:start,endAngleDegrees:end,
})
const line=(source,reverse=false)=>({source,reverse})
const upper=(source=0,reverse=false,half=1)=>({source,reverse,half})
const edge=(from,to,...uses)=>({from,to,uses})
const ids=n=>Array.from({length:n},(_,i)=>i)

// Even a missed cut must preserve each source's directed boundary, all
// half-edge cycles, one exterior walk per component and Euler's formula.
// Each example has one arc. A bounded face, if present, owns walk 1.
function fixture(raw,points,ends,endExact=true) {
  const source=raw.findIndex(row=>!Array.isArray(row))
  const [start,end]=ends[source]
  const sources=raw.map(row=>{
    if (!Array.isArray(row)) return structuredClone(row)
    const [x,y,bulge,u,v]=row
    return {start:[x,y,0],end:[u,v,0],bulge}
  })
  const angleBounds=[{source,start,end,bits:96,startExact:true,endExact}]
  return (edges,walks,bounded=false)=>{
    const group=ids(points.length)
    const balance=raw.map(()=>points.map(()=>0))
    for (const {from,to,uses} of edges) {
      const left=group[from],right=group[to]
      for (const i of group.keys()) if (group[i]===right) group[i]=left
      for (const {source,reverse} of uses) {
        balance[source][from]+=reverse?-1:1
        balance[source][to]+=reverse?1:-1
      }
    }
    for (const [i,[s,t]] of ends.entries())
      assert.deepEqual(balance[i],group.map((_,j)=>Number(j===s)-Number(j===t)))
    const origin=h=>h&1?edges[h>>1].to:edges[h>>1].from
    assert.deepEqual(walks.flat().sort((i,j)=>i-j),ids(2*edges.length))
    for (const walk of walks) for (const [i,h] of walk.entries())
      assert.equal(origin(h^1),origin(walk[(i+1)%walk.length]))
    const holes=bounded?[0]:ids(walks.length)
    const faces=[{shell:null,holes}]
    if (bounded) faces.push({shell:1,holes:[]})
    const components=new Set(group)
    assert.equal(walks.length,holes.length+faces.length-1)
    assert.equal(holes.length,components.size)
    assert.deepEqual(new Set(holes.map(i=>group[origin(walks[i][0])])),components)
    assert.equal(points.length-edges.length+faces.length,1+components.size)
    return {schema:'kjdraw.algebraic-network.v1',exponent:0,sources,angleBounds,
      points,edges,walks,faces}
  }
}

function exact(raw,g,turns,contacts=1) {
  const result=auditNetwork(raw,g)
  const {vertices,edges,uses,tangencies,angles,topology,displacement}=result
  const useCount=g.edges.reduce((n,e)=>n+e.uses.length,0)
  assert.deepEqual([vertices,edges,uses,result.contacts,tangencies,topology.components,topology.faces],
    [g.points.length,g.edges.length,useCount,contacts,0,1,g.faces.length])
  assert.deepEqual(angles.map(({evidence})=>evidence.turn.join('/')),turns)
  assert.ok(angles.every(({evidence})=>evidence.exact))
  assert.deepEqual(displacement.unionUpper,{mantissa:'0',exponent:0})
}

// Reflect across x=y to exchange 30° and 60°. Keep the stored edges
// fixed while independently reversing the source arc and the segment.
for (const vertical of [false,true]) for (const reverse of [false,true]) {
  const tip=vertical?60:30, axis=vertical?90:0
  test(`${tip}° ${reverse?'start':'end'} splits the interior of a ${vertical?'vertical':'horizontal'} line`,()=>{
    for (const back of [false,true]) {
      const curve=reverse?arc(tip,axis,!vertical):arc(axis,tip,vertical)
      delete curve[reverse?'endAngleDegrees':'startAngleDegrees']
      const segment=vertical?[1.5,2,0,1.5,3]:[2,1.5,0,3,1.5]
      const row=back?[...segment.slice(3),0,...segment.slice(0,2)]:segment
      const raw=vertical?[row,curve]:[curve,row]
      const points=vertical?[north,b,point(3,4,2),point(3,6,2)]:[east,a,point(4,3,2),point(6,3,2)]
      const ends=[reverse?[1,0]:[0,1],back?[3,2]:[2,3]]
      const graph=fixture(raw,points,vertical?ends.reverse():ends)
      const sweep=edge(0,1,upper(raw.indexOf(curve),reverse,curve.clockwise?0:1))
      const use=line(raw.indexOf(row),back)
      const walk=vertical?[0,4,5,3,2,1]:[0,3,2,4,5,1]
      const good=graph([sweep,edge(2,1,use),edge(1,3,use)],[walk])
      const turns=vertical?['1/4','1/6']:['0/1','1/12']
      exact(raw,good,reverse?turns.reverse():turns)
      // The arc retains the radical vertex even when the line bypasses it.
      const missed=graph([sweep,edge(2,3,use)],[[0,1],[2,3]])
      assert.throws(()=>auditNetwork(raw,missed),/incorrect atomic edge count/)
    }
  })
}

test('30° to 60° closes a face with two lines meeting at (3/2,3/2)',()=>{
  const raw=[arc(30,60),[1.5,1.5,0,3,1.5],[1.5,3,0,1.5,1.5]]
  const graph=fixture(raw,[a,b,point(3,3,2),point(6,3,2),point(3,6,2)],[[0,1],[2,3],[4,2]])
  const sweep=edge(0,1,upper()), h=line(1), v=line(2,true)
  const horizontal=[edge(2,0,h),edge(0,3,h)], vertical=[edge(2,1,v),edge(1,4,v)]
  const good=graph([sweep,...horizontal,...vertical],[[1,4,5,3,6,8,9],[0,7,2]],true)
  exact(raw,good,['1/12','1/6'],3)
  // Each single omission opens the face but leaves a connected tree.
  for (const missed of [
    graph([sweep,edge(2,3,h),...vertical],[[0,5,2,3,4,6,7,1]]),
    graph([sweep,...horizontal,edge(2,4,v)],[[0,1,4,5,3,6,7,2]]),
    graph([sweep,edge(2,3,h),edge(2,4,v)],[[0,1],[2,3,4,5]]),
  ]) assert.throws(()=>auditNetwork(raw,missed),/incorrect atomic edge count/)
})

test('a vertical segment ending at the midpoint of the 30° to 150° arc splits the arc',()=>{
  const raw=[arc(30,150),[0,4,0,0,3]]
  const graph=fixture(raw,[a,north,point(0,3,2,-3,0,3),point(0,4)],[[0,2],[3,1]])
  const stem=edge(3,1,line(1))
  const good=graph([edge(0,1,upper()),edge(1,2,upper()),stem],[[0,2,3,5,4,1]])
  exact(raw,good,['1/12','5/12'])
  const missed=graph([edge(0,2,upper()),stem],[[0,1],[2,3]])
  assert.throws(()=>auditNetwork(raw,missed),/incorrect atomic edge count/)
})

test('both ends of a 30° to 150° cap cut a chord and its reversed copy',()=>{
  const raw=[arc(30,150),[-3,1.5,0,3,1.5],[3,1.5,0,-3,1.5]]
  const points=[a,point(0,3,2,-3,0,3),point(-6,3,2),point(6,3,2)]
  const graph=fixture(raw,points,[[0,1],[2,3],[3,2]])
  const sweep=edge(0,1,upper()), chord=(i,j)=>edge(i,j,line(1),line(2,true))
  const good=graph([sweep,chord(2,1),chord(1,0),chord(0,3)],[[1,6,7,5,3,2],[0,4]],true)
  exact(raw,good,['1/12','5/12'],2)
  for (const missed of [
    graph([sweep,chord(2,1),chord(1,3)],[[0,4,5,3,2,1]]),
    graph([sweep,chord(2,0),chord(0,3)],[[0,1,4,5,3,2]]),
  ]) assert.throws(()=>auditNetwork(raw,missed),/incorrect atomic edge count/)

  // Preserve all counts and the closed face, but skip the first root on
  // the way in and the second on the way out, backtracking in between.
  const swapped=graph([sweep,chord(2,0),chord(0,1),chord(1,3)],[[1,3,2,4,6,7],[0,5]],true)
  assert.throws(()=>auditNetwork(raw,swapped),/nonconsecutive or duplicate edge/)
})

// Independently approximate the half-angle pi*n/d < 0.61, then square
// (c + i*s) and normalize to obtain an exactly on-circle rational point.
// Through degree 33 the omitted terms are below 10^-43. Truncations at
// scale 10^40 contribute less than 10^-37, well inside the 96-bit bound.
function tip69([n,d]) {
  const S=10n**40n, pi=31415926535897932384626433832795028841971n
  const x=pi*n/d
  let c=S,s=x,dc=S,ds=x
  for (let i=2n;i<=32n;i+=2n) {
    dc=-dc*x*x/(S*S*i*(i-1n))
    ds=-ds*x*x/(S*S*i*(i+1n))
    c+=dc
    s+=ds
  }
  return point(3n*(c*c-s*s),6n*c*s,c*c+s*s)
}

test('the 30° contact persists while the 69° phase decides a second cut',()=>{
  // In units of 2^-52, the two terminal x values lie near
  // 4841837292101229.069 and 4841837292101230.003, respectively.
  const N=2420918646050615n,D=1n<<51n,X=Number(N)/Number(D)
  const cut=point(N,0,D,0,1,9n*D*D-N*N)
  for (const degree of [true,false]) {
    const curve=arc(30,69)
    if (!degree) delete curve.endAngleDegrees
    const turn=degree?[23n,120n]:[BigInt(curve.endAngle*2**52),BigInt(2*Math.PI*2**52)]
    const tip=tip69(turn)
    // On this upper arc x decreases. The entire permitted endpoint disk
    // lies strictly to the left of X with degrees, to the right without.
    const gap=BigInt(tip.x)*D-N*BigInt(tip.w)
    assert.ok((degree?-gap:gap)*2n**93n>3n*D*BigInt(tip.w))
    const raw=[curve,[2,1.5,0,3,1.5],[X,2,0,X,3]]
    const points=[a,tip,point(4,3,2),point(6,3,2),point(N,2n*D,D),point(N,3n*D,D)]
    const ends=[[0,1],[2,3],[4,5]]
    const horizontal=[edge(2,0,line(1)),edge(0,3,line(1))]
    const separate=fixture(raw,points,ends,false)(
      [edge(0,1,upper()),...horizontal,edge(4,5,line(2))],[[0,1,4,5,3,2],[6,7]])
    const crossing=fixture(raw,[...points,cut],ends,false)(
      [edge(0,6,upper()),edge(6,1,upper()),...horizontal,edge(4,6,line(2)),edge(6,5,line(2))],
      [[0,9,8,2,3,10,11,1,6,7,5,4]])
    const good=degree?crossing:separate
    const {angles,contacts,topology}=auditNetwork(raw,good)
    assert.deepEqual(angles.map(t=>t.evidence.turn),[['1','12'],turn.map(String)])
    assert.deepEqual([contacts,topology.components],degree?[2,1]:[1,2])
    if (degree) {
      assert.throws(()=>auditNetwork(raw,separate),/missing cross-support contact/)
      // Even two matching source records cannot change the conversion order.
      const [bad,badGraph]=structuredClone([raw,good])
      bad[0].endAngle=badGraph.sources[0].endAngle=69/180*Math.PI
      assert.notEqual(bad[0].endAngle,curve.endAngle)
      assert.throws(()=>auditNetwork(bad,badGraph),/degree\/radian mismatch/)
    } else {
      assert.throws(()=>auditNetwork(raw,crossing),/extraneous vertex/)
    }
  }
})
