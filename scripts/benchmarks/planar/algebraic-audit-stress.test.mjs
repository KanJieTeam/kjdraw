// Synthetic certificates built from known cells. Neither validator constructs
// the expected graph, including the walks, source uses and hole ownership.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {checkNetwork} from './algebraic-network-check.mjs'

function fixture(exponent) {
  const raw=[], g={schema:'kjdraw.algebraic-network.v1',exponent,sources:[],
    points:[],edges:[],walks:[],faces:[{shell:null,holes:[]}]}
  function source(row) {
    raw.push(row)
    if (!Array.isArray(row)) return g.sources.push(structuredClone(row))-1
    const [x,y,bulge,a,b]=row
    return g.sources.push({start:[x,y,0],end:[a,b,0],bulge})-1
  }
  function point(x,y,u=0,v=0,r=0,w=1) {
    return g.points.push({x:String(x),y:String(y),u:String(u),v:String(v),r:String(r),w:String(w)})-1
  }
  const edge=(from,to,uses)=>2*(g.edges.push({from,to,uses})-1)
  const walk=path=>g.walks.push(path)-1
  return {raw,g,source,point,edge,walk}
}

// Rotate (m-i,i) through four quadrants. For even m this includes both
// seams and all diagonal octants. At radius j the hit is j*(x,y)*sqrt(D)/D.
// Each diameter runs from its negative tip through every ring to its positive tip.
function polar(n,m,exponent) {
  const {raw,g,source,point,edge,walk}=fixture(exponent)
  const scale=2**exponent, d=4*m, rays=[]
  for (let i=0;i<m;i++) rays.push([m-i,i])
  for (let i=0;i<3*m;i++) {
    const [x,y]=rays[i]
    rays.push([-y,x])
  }
  const tips=rays.map(([x,y])=>[x*(n+1),y*(n+1)])
  const lines=tips.slice(0,d/2).map(([x,y])=>source([-x*scale,-y*scale,0,x*scale,y*scale]))
  let prev=Array(d).fill(point(0,0)), inner=[]
  const spokes=ends=>ends.map((to,i)=>edge(prev[i],to,[{source:lines[i%(d/2)],reverse:i>=d/2}]))
  g.angleBounds=[]
  for (let j=1;j<=n;j++) {
    const nodes=rays.map(([x,y])=>{
      const D=x*x+y*y
      return point(0,0,j*x,j*y,D,D)
    })
    const radius=j*scale, clockwise=j%2===0
    const circle=source({center:[0,0,0],radius,clockwise})
    const upper=source([-radius,0,-1,radius,0])
    // Omit the north quadrant. The long arc covers two disjoint portions
    // of the upper half and shares the lower half with the full circle.
    const [a,b]=clockwise?[3,1]:[1,3]
    const arc=source({center:[0,0,0],radius,clockwise:!clockwise,
      startAngle:a*Math.PI/4,endAngle:b*Math.PI/4})
    g.angleBounds.push({source:arc,start:nodes[a*m/2],end:nodes[b*m/2],
      startExact:true,endExact:true,bits:96})
    const radial=spokes(nodes)
    const rim=nodes.map((from,i)=>{
      const half=Number(i<d/2)^Number(clockwise)
      const uses=[{source:circle,half,reverse:clockwise}]
      if (i<d/2) uses.push({source:upper,reverse:true})
      if (i<m/2 || i>=3*m/2) uses.push({source:arc,half:1-half,reverse:!clockwise})
      return edge(from,nodes[(i+1)%d],uses)
    })
    for (let i=0;i<d;i++) {
      const path=[radial[i],rim[i],radial[(i+1)%d]^1]
      if (j>1) path.push(inner[i]^1)
      g.faces.push({shell:walk(path),holes:[]})
    }
    prev=nodes
    inner=rim
  }
  const tails=spokes(tips.map(([x,y])=>point(x,y))), outside=[]
  for (let i=d-1;i>=0;i--) outside.push(inner[i]^1,tails[i],tails[i]^1)
  g.faces[0].holes.push(walk(outside))
  // Each diameter pair contributes one contact at the same central vertex.
  // Each ring contributes d contacts and d + d/2 + 3d/4 circular uses.
  const expected={vertices:1+(n+1)*d,edges:(2*n+1)*d,walks:n*d+1,faces:n*d+1,
    components:1,uses:d*(n+1)+n*d*9/4,contacts:n*d+lines.length*(lines.length-1)/2}
  return {raw,g,expected}
}

// All horizontal extrema round back to the same binary64 coordinate.
// Outermost first, each bounded face owns the next circle's exterior.
function nested() {
  const {raw,g,source,point,edge,walk}=fixture(-1074)
  const c=1000000000n<<1074n
  for (const k of [-30,-31,-300,-1073,-1074]) {
    const r=1n<<BigInt(k+1074)
    const left=point(c-r,-c), right=point(c+r,-c)
    const id=source({center:[1e9,-1e9,0],radius:2**k,clockwise:false})
    const low=edge(left,right,[{source:id,half:0,reverse:false}])
    const high=edge(right,left,[{source:id,half:1,reverse:false}])
    g.faces.at(-1).holes.push(walk([high^1,low^1]))
    g.faces.push({shell:walk([low,high]),holes:[]})
  }
  return {raw,g,expected:{vertices:10,edges:10,walks:10,faces:6,components:5,uses:10,contacts:0}}
}

// Fixed-seed Fisher-Yates. Keep face zero and update every reference,
// including half-edge parity when changing the stored edge direction.
function permute(mesh,seed) {
  const {raw,g}=mesh
  function shuffle(rows,start=0) {
    const map=rows.map((_,i)=>i)
    for (let i=map.length-1;i>start;i--) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      const j=start+seed%(i-start+1)
      const t=map[j]
      map[j]=map[i]
      map[i]=t
    }
    rows.slice().forEach((row,i)=>{rows[map[i]]=row})
    return map
  }
  const sources=shuffle(g.sources), points=shuffle(g.points), edges=shuffle(g.edges)
  const walks=shuffle(g.walks)
  shuffle(g.faces,1)
  raw.slice().forEach((row,i)=>{raw[sources[i]]=row})
  if (g.angleBounds) {
    for (const b of g.angleBounds) {
      b.source=sources[b.source]
      b.start=points[b.start]
      b.end=points[b.end]
    }
    g.angleBounds.sort((a,b)=>a.source-b.source)
  }
  const flip=i=>i%3!==0
  for (const [i,e] of g.edges.entries()) {
    const from=points[e.from], to=points[e.to]
    e.from=flip(i)?to:from
    e.to=flip(i)?from:to
    for (const u of e.uses.reverse()) {
      u.source=sources[u.source]
      if (flip(i)) u.reverse=!u.reverse
    }
  }
  for (const [i,path] of g.walks.entries()) {
    const ids=path.map(h=>{
      const j=edges[h>>1]
      return 2*j+((h&1)^Number(flip(j)))
    })
    const offset=(i+1)%ids.length
    g.walks[i]=ids.slice(offset).concat(ids.slice(0,offset))
  }
  for (const f of g.faces) {
    if (f.shell!==null) f.shell=walks[f.shell]
    f.holes=f.holes.map(w=>walks[w])
  }
  // Halve the grid unit and double the exact numerators via sqrt(4D).
  g.exponent--
  for (const p of g.points) {
    p.x=String(2n*BigInt(p.x))
    p.y=String(2n*BigInt(p.y))
    p.r=String(4n*BigInt(p.r))
  }
  return mesh
}

for (const verify of [checkNetwork,auditNetwork]) {
  function accept({raw,g,expected}) {
    const {vertices,edges,walks,faces,components,uses}=expected
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length,
      g.edges.reduce((sum,e)=>sum+e.uses.length,0)],[vertices,edges,walks,faces,uses])
    const report=verify(raw,g)
    if (verify===checkNetwork) assert.equal(report.components,components)
    else {
      const {vertices,edges,uses,contacts,topology:{walks,faces,components}}=report
      assert.deepEqual({vertices,edges,uses,contacts,walks,faces,components},expected)
    }
  }
  test(verify.name+' / 32 rays, 8 rings and 256 known bounded cells',()=>{
    const mesh=polar(8,8,0)
    accept(mesh)
    accept(permute(mesh,0x51a7))
  })

  test(verify.name+' / identical polar cells at subnormal and large scales',()=>{
    for (const exponent of [-1074,24]) accept(permute(polar(3,4,exponent),0xcafe))
  })

  test(verify.name+' / one corrupt use or walk in a relabelled mesh',()=>{
    const mesh=permute(polar(2,2,0),0x1234)
    accept(mesh)
    const {raw,g}=mesh
    const shared=g.edges.findIndex(e=>e.uses.length===3)
    for (const [label,damage] of [
      ['missing overlap',h=>{h.edges[shared].uses=h.edges[shared].uses.filter(u=>'half' in u)}],
      ['wrong half',h=>{h.edges[shared].uses.find(u=>'half' in u).half^=1}],
      ['wrong direction',h=>{const u=h.edges[shared].uses[0]; u.reverse=!u.reverse}],
      ['wrong turn',h=>{h.walks[h.faces[1].shell].reverse()}],
    ]) {
      const bad=structuredClone(g)
      damage(bad)
      assert.throws(()=>verify(raw,bad),Error,label)
    }
  })

  test(verify.name+' / nested sub-ULP circles keep distinct vertices and exact owners',()=>{
    const mesh=nested()
    accept(mesh)
    const {raw,g}=permute(mesh,0x9876)
    accept(mesh)
    const moved=structuredClone(g)
    moved.points[0].x=String(BigInt(moved.points[0].x)+1n)
    assert.throws(()=>verify(raw,moved),Error,'half a minimum subnormal displacement')
    const [a,b]=g.faces.slice(1).filter(f=>f.holes.length)
    const tmp=a.holes
    a.holes=b.holes
    b.holes=tmp
    assert.throws(()=>verify(raw,g),Error,'swapped holes with all walk counts preserved')
  })
}
