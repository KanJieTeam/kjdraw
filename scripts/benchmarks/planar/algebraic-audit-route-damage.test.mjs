import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyRoutes} from './algebraic-audit-route-proof.mjs'

const point=(x,y,w=1)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})
const use=(source,reverse=false)=>({source,reverse})
const half=(source,half,reverse=false)=>({source,half,reverse})
const edge=(from,to,...uses)=>({from,to,uses})
const circle=clockwise=>({center:[0,0,0],radius:2,clockwise})
const arc=(startAngle,endAngle,clockwise)=>({...circle(clockwise),startAngle,endAngle})

// CCW ring L(0) -> B(3) -> R(1) -> P(4) -> T(2) -> L. P is a
// rational proxy just above R, with half-angle tangent 1/q. Both
// long ARCs cross both seams. The diameter has cuts M(5) and N(6).
function control() {
  const a=2**-80,q=1n<<81n,top=Math.PI/2
  const raw=[
    circle(false),circle(true),arc(top,a,false),arc(a,top,true),
    [-2,0,-1,2,0],[-2,0,0,2,0],[2,0,0,-2,0],
    [0,0,0,0,0],[1,0,0,-1,0],[-2,0,1,2,0],arc(top,a,true),arc(-top,top,false),
  ]
  const sources=raw.map(row=>{
    if (!Array.isArray(row)) return structuredClone(row)
    const [x,y,bulge,u,v]=row
    return {start:[x,y,0],end:[u,v,0],bulge}
  })
  const points=[point(-2,0),point(2,0),point(0,2),point(0,-2),
    point(2n*(q*q-1n),4n*q,q*q+1n),point(-1,0),point(1,0)]
  const angleBounds=[
    {source:2,start:2,end:4,bits:96,startExact:true,endExact:false},
    {source:3,start:4,end:2,bits:96,startExact:false,endExact:true},
    {source:10,start:2,end:4,bits:96,startExact:true,endExact:false},
    {source:11,start:3,end:2,bits:96,startExact:true,endExact:true},
  ]
  // The storage direction and the first use vary independently.
  const edges=[
    edge(4,1,half(0,1,true),half(1,0),half(2,1,true),half(3,0),use(4),half(11,1,true)),
    edge(0,3,use(9),half(1,1,true),half(0,0),half(3,1,true),half(2,0)),
    edge(0,2,half(3,0),half(0,1,true),half(1,0),half(2,1,true),use(4)),
    edge(1,3,half(0,0,true),half(1,1),half(2,0,true),half(3,1),use(9,true),half(11,0,true)),
    edge(4,2,half(1,0,true),half(0,1),use(4,true),half(10,0,true),half(11,1)),
    edge(0,5,use(5),use(6,true)),
    edge(6,5,use(6),use(5,true),use(8)),
    edge(6,1,use(5),use(6,true)),
  ]
  const walks=[[4,9,0,6,3],[2,7,15,12,11],[1,8,5,10,13,14]]
  const faces=[{shell:null,holes:[0]},{shell:1,holes:[]},{shell:2,holes:[]}]
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources,points,
    angleBounds,edges,walks,faces}
  const evidence=auditNetwork(raw,graph,{closed:true})
  assert.deepEqual(evidence.correspondence.routes,[
    {source:0,path:[2,7,1,8,5]}, {source:1,path:[4,9,0,6,3]},
    {source:2,path:[5,2,7,1]},   {source:3,path:[0,6,3,4]},
    {source:4,path:[4,9,0]},     {source:5,path:[10,13,14]},
    {source:6,path:[15,12,11]},  {source:8,path:[12]},
    {source:9,path:[2,7]},       {source:10,path:[9]},
    {source:11,path:[7,1,8]},
  ])
  verifyRoutes(raw,graph,evidence)
  return {raw,graph,evidence}
}

// Only the intact control goes through the audit. Each forgery goes
// directly to the route verifier, without replay or an evidence diff.
function reject(sample,damage,label=String(damage)) {
  const {raw,graph,evidence}=structuredClone(sample)
  damage(evidence.correspondence.routes,graph.edges,evidence)
  assert.throws(()=>verifyRoutes(raw,graph,evidence),{name:'Error'},label)
}

const member=(edges,i,source)=>edges[i].uses.find(u=>u.source===source)

test('routes are ordered by source, skipping only the ignored zero-length line',()=>{
  const sample=control()
  reject(sample,(_,edges,proof)=>delete proof.correspondence.routes)
  reject(sample,r=>r.reverse())
  reject(sample,r=>r.splice(6,1))
  reject(sample,r=>r.splice(6,0,structuredClone(r[6])))
  reject(sample,r=>r.push(structuredClone(r.at(-1))))
  reject(sample,r=>r.splice(7,0,{source:7,path:[]}))
  reject(sample,(_,e)=>e[6].uses.push(use(7)))
  reject(sample,r=>r[7].source=7)
  reject(sample,r=>r[7].source='8')
  reject(sample,r=>r[7].path=[])
})

test('a path must list the directed uses exactly once in connected order',()=>{
  const sample=control()
  reject(sample,r=>r[3].path.reverse())
  reject(sample,r=>r[2].path=[5,7,2,1]) // Same first and last, same directed uses.
  reject(sample,r=>r[5].path.splice(1,1))
  reject(sample,r=>r[6].path[1]=15)
  reject(sample,r=>r[6].path.splice(1,0,12,13)) // Connected backtrack.
  reject(sample,r=>r[5].path[1]^=1)
  reject(sample,r=>r[1].path.push(...r[1].path)) // Two complete laps.
  for (const h of [-1,16,12.5,'12',2**32+12,[12]])
    reject(sample,r=>r[7].path[0]=h,'invalid step '+JSON.stringify(h))
})

test('equal endpoints do not allow paths to trade sources',()=>{
  const sample=control()
  // Same length and same endpoints, preserving the global half-edge counts.
  reject(sample,r=>[r[4].path,r[5].path]=[r[5].path,r[4].path])
  // Complementary bulges and complementary ARCs respectively.
  reject(sample,r=>[r[4].path,r[8].path]=[r[8].path,r[4].path])
  reject(sample,r=>[r[2].path,r[9].path]=[r[9].path,r[2].path])
})

test('opposite and coincident uses are checked separately at every split',()=>{
  const sample=control()
  // N -> M belongs to both 6 and 8, M -> N to 5. Replacing use 8
  // with a duplicate of 6 preserves even the two direction counts.
  reject(sample,(_,e)=>member(e,6,8).source=6)
  reject(sample,(_,e)=>member(e,6,5).reverse=false)
  reject(sample,(_,e)=>member(e,6,8).reverse=true)
  reject(sample,(_,e)=>e[6].uses.push(use(8)))
  reject(sample,(_,e)=>e[5].to=6) // The next step still starts at M.
  reject(sample,(_,e)=>e[4].from=3) // R -> P no longer joins P -> T.
})

test('matching paths and uses must still follow the original line and bulge order',()=>{
  const sample=control()
  // L -> N -> M -> R and its reverse still connect at each cut.
  // The short line N -> M stays intact, including its direction.
  reject(sample,(r,e)=>{
    e[5].to=6
    e[7].from=5
    for (const source of [5,6]) {
      r[source].path[1]^=1
      const u=member(e,6,source)
      u.reverse=!u.reverse
    }
  })
  // Exchange upper and lower L -> R semicircles, including ownership.
  reject(sample,(r,e)=>{
    for (const h of r[4].path) member(e,h>>1,4).source=9
    for (const h of r[8].path) member(e,h>>1,9).source=4
    ;[r[4].path,r[8].path]=[r[8].path,r[4].path]
  })
})

test('transferring a connected prefix or suffix with its use changes the raw endpoints',()=>{
  const sample=control()
  // Both reverse lines still run west. Only their starts or only their
  // ends change, and the path and use counts still match on every edge.
  reject(sample,(r,e)=>{
    r[7].path.unshift(r[6].path.shift())
    member(e,7,6).source=8
  })
  reject(sample,(r,e)=>{
    r[7].path.push(r[6].path.pop())
    member(e,5,6).source=8
  })
  // Move the common endpoint of the two clockwise ARCs from P to R.
  // The transferred P -> R still has half 0 and its original direction.
  reject(sample,(r,e)=>{
    r[9].path.push(r[3].path.shift())
    member(e,0,3).source=10
  })
})

test('a full lap starts at the left seam even if all half labels move with it',()=>{
  const sample=control()
  for (const source of [0,1]) {
    const count=sample.evidence.correspondence.routes[source].path.length
    for (let shift=1;shift<count;shift++) reject(sample,r=>{
      const path=r[source].path
      path.push(...path.splice(0,shift))
    },'circle '+source+' shifted by '+shift)
    // Start at R, disguising R -> L as the first half.
    reject(sample,(r,e)=>{
      const path=r[source].path
      path.push(...path.splice(0,source===0?2:3))
      for (const h of path) member(e,h>>1,source).half^=1
    },'circle '+source+' starting at R with swapped halves')
  }
})

test('only circle and ARC uses have halves, changing exactly at the seams',()=>{
  const sample=control()
  reject(sample,(_,e)=>member(e,3,0).half=1) // Switch at B instead of R.
  reject(sample,(_,e)=>member(e,1,2).half=1) // 1,0,0,1 becomes 1,1,0,1.
  reject(sample,(_,e)=>member(e,1,3).half=0) // 0,1,1,0 becomes 0,1,0,0.
  reject(sample,(_,e)=>member(e,0,11).half=0) // Switch at P instead of R.
  reject(sample,(_,e)=>delete member(e,4,10).half)
  reject(sample,(_,e)=>member(e,4,4).half=0)
  reject(sample,(_,e)=>member(e,6,8).half=1)
})

test('reversing a path, every use and both halves cannot change the requested sense',()=>{
  const sample=control()
  // The reversed circles still start at L and switch at R. The reversed
  // major ARCs now match the entire route of the opposing source.
  for (const source of [0,1,2,3]) reject(sample,(r,e)=>{
    const path=r[source].path.reverse().map(h=>h^1)
    r[source].path=path
    for (const h of path) {
      const u=member(e,h>>1,source)
      u.reverse=!u.reverse
      u.half^=1
    }
  },'joint reversal of source '+source)
})

test('a shortcut on the correct half can still traverse it in the wrong direction',()=>{
  const sample=control()
  // Give the long CCW ARC the short clockwise T -> P edge. Both
  // vertices lie on half 1 for source 2, where x must decrease.
  reject(sample,(r,e,proof)=>{
    for (const h of r[2].path) {
      const edge=e[h>>1]
      edge.uses=edge.uses.filter(u=>u.source!==2)
    }
    proof.uses-=r[2].path.length-1
    r[2].path=[9]
    e[4].uses.push(half(2,1,true))
  })
})

test('an ARC cannot wind an extra turn using distinct edges and valid local halves',()=>{
  const sample=control()
  // Prepend T -> R -> B -> L -> T to the short clockwise T -> P.
  // A forged unsplit T -> R avoids repeating the final T -> P edge.
  reject(sample,(r,e,proof)=>{
    e.push(edge(2,1,half(10,0)))
    e[3].uses.push(half(10,1))
    e[1].uses.push(half(10,1,true))
    e[2].uses.push(half(10,0))
    r[9].path.unshift(16,6,3,4)
    proof.edges++
    proof.uses+=4
  })
})
