import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkNetwork} from './algebraic-network-check.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'

const use=(source,reverse=false)=>({source,reverse})
const half=(source,half,reverse=false)=>({source,half,reverse})
const edge=(from,to,...uses)=>({from,to,uses})
const ids=n=>Array.from({length:n},(_,i)=>i)
const numeric=(a,b)=>a-b

// Even the forgeries have closed walks, one visit per half-edge, one owner
// per walk and consistent Euler counts. Point tuples [x,y,w,u,v,r] encode
// ((x+u*sqrt(r))/w, (y+v*sqrt(r))/w).
function graph(points,edges,walks,faces=[[null,0]],angleBounds) {
  const origin=h=>h&1 ? edges[h>>1].to : edges[h>>1].from
  assert.deepEqual(walks.flat().sort(numeric),ids(2*edges.length))
  for (const w of walks) for (const [i,h] of w.entries())
    assert.equal(origin(h^1),origin(w[(i+1)%w.length]))
  assert.deepEqual(faces.flat().filter(i=>i!==null).sort(numeric),ids(walks.length))
  const group=ids(points.length)
  for (const {from,to} of edges) {
    const a=group[from], b=group[to]
    for (const i of group.keys()) if (group[i]===b) group[i]=a
  }
  const components=new Set(group).size
  assert.equal(faces.reduce((n,f)=>n+f.length-1,0),components)
  assert.equal(points.length-edges.length+faces.length,1+components)
  return {schema:'kjdraw.algebraic-network.v1',exponent:0,
    points:points.map(([x,y,w=1,u=0,v=0,r=0])=>({
      x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),
    })),
    edges,walks,faces:faces.map(([shell,...holes])=>({shell,holes})),
    ...(angleBounds && {angleBounds})}
}

function compare(raw,good,damage) {
  const sources=raw.map(row=>{
    if (!Array.isArray(row)) return structuredClone(row)
    const [x,y,bulge,u,v]=row
    return {start:[x,y,0],end:[u,v,0],bulge}
  })
  const inputs=g=>structuredClone([raw,{...g,sources}])
  for (const verify of [checkNetwork,auditNetwork]) {
    const result=verify(...inputs(good))
    assert.ok(result && typeof result==='object',verify.name)
    for (const [label,g] of Object.entries(damage)) {
      const args=inputs(g)
      assert.throws(()=>verify(...args),Error,verify.name+' accepted '+label)
    }
  }
}

test('a line and two internally tangent semicircles share a curvature-ordered fan',()=>{
  const raw=[[-2,-2,-1,2,-2],[-1,-1,-1,1,-1],[-3,0,0,3,0]]
  const points=[[-2,-2],[0,0],[2,-2],[-1,-1],[1,-1],[-3,0],[3,0]]
  const edges=[edge(0,1,use(0)),edge(1,2,use(0)),edge(3,1,use(1)),edge(1,4,use(1)),
    edge(5,1,use(2)),edge(1,6,use(2))]
  // Along either tangent the radius-2 branch lies between the line and radius-1 branch.
  const good=graph(points,edges,[[0,9,8,10,11,2,3,6,7,5,4,1]])
  compare(raw,good,{
    'reversed curvature order':graph(points,edges,[[0,5,4,9,8,10,11,6,7,2,3,1]]),
    'unsplit tangent line':graph(points,[...edges.slice(0,4),edge(5,6,use(2))],
      [[0,2,3,6,7,5,4,1],[8,9]],[[null,0,1]]),
    'missing tangency':graph(points.filter((_,i)=>i!==1),
      [edge(0,1,use(0)),edge(2,3,use(1)),edge(4,5,use(2))],
      [[0,1],[2,3],[4,5]],[[null,0,1,2]]),
  })
})

test('a full circle, reversed semicircle and short cap coincide on one atomic edge',()=>{
  const raw=[{center:[0,0,0],radius:5,clockwise:false},[-5,0,-1,5,0],[4,3,.5,-4,3]]
  const points=[[-5,0],[5,0],[4,3],[-4,3]]
  const ring=(...middle)=>[edge(0,1,half(0,0)),edge(1,2,half(0,1),use(1,true)),
    edge(2,3,half(0,1),...middle),edge(3,0,half(0,1),use(1,true))]
  const disk=(edges,faces=[[null,1],[0]])=>graph(points,edges,[[0,2,4,6],[1,7,5,3]],faces)
  const complete=ring(use(2),use(1,true))
  const wrongHalf=structuredClone(complete)
  wrongHalf[2].uses[0].half=0
  compare(raw,disk(complete),{
    'cap attributed to the lower half':disk(wrongHalf),
    'gap in reversed source':disk(ring(use(2))),
    'repeated use in place of cap':disk(ring(use(1,true),use(1,true))),
    'swapped inside and outside':disk(complete,[[null,0],[1]]),
    'unmerged interval bounding a fictitious face':graph(points,[...ring(use(2)),edge(3,2,use(1))],
      [[0,2,4,6],[1,7,8,3],[5,9]],[[null,1],[0],[2]]),
  })
})

test('two transverse bulge contacts have the same x but opposite radical ordinates',()=>{
  // The two facing semicircles meet at (1, +/-sqrt(3)). Keeping either
  // contact alone gives a tree with the correct local turns at that contact.
  const raw=[[0,-2,1,0,2],[2,-2,-1,2,2]]
  const ends=[[0,-2],[0,2],[2,-2],[2,2]]
  const low=[1,0,1,0,-1,3], high=[1,0,1,0,1,3]
  const lens=(a,b)=>graph([...ends,a,b],
    [edge(0,4,use(0)),edge(4,5,use(0)),edge(5,1,use(0)),
      edge(2,4,use(1)),edge(4,5,use(1)),edge(5,3,use(1))],
    [[2,9],[0,8,4,5,10,11,3,7,6,1]],[[null,1],[0]])
  const tree=(p,walk)=>graph([...ends,p],
    [edge(0,4,use(0)),edge(4,1,use(0)),edge(2,4,use(1)),edge(4,3,use(1))],[walk])
  compare(raw,lens(low,high),{
    'missing upper crossing':tree(low,[0,6,7,2,3,5,4,1]),
    'missing lower crossing':tree(high,[0,5,4,2,3,6,7,1]),
    'reversed cut order':lens(high,low),
  })
})

const arc=(startAngle,endAngle,clockwise=false)=>({center:[0,0,0],radius:1,startAngle,endAngle,clockwise})
const bound=(source,start,end)=>({source,start,end,startExact:true,endExact:false,bits:96})

// Adjacent binary64 angles at 2^-80 differ by 2^-132. The rational
// unit-circle parameter k/q approximates tan(angle/2). Moving by one
// increment stays well inside the 96-bit error disk of either endpoint.
const a=2**-80, step=2**-132, n=1n<<52n
function tip(k) {
  const q=1n<<133n
  return [q*q-k*k,2n*q*k,q*q+k*k]
}

test('a one-ulp gap, touch and overlap on the same circle cannot be interchanged',()=>{
  const right=[1,0], top=[0,1], lo=tip(n), hi=tip(n+1n)
  const first=half(0,1), second=half(1,0,true)
  const gap=graph([right,lo,hi,top],[edge(0,1,first),edge(2,3,second)],
    [[0,1],[2,3]],[[null,0,1]],[bound(0,0,1),bound(1,3,2)])
  const touch=graph([right,lo,top],[edge(0,1,first),edge(1,2,second)],
    [[0,2,3,1]],[[null,0]],[bound(0,0,1),bound(1,2,1)])
  const overlap=graph([right,lo,hi,top],[edge(0,1,first),edge(1,2,first,second),edge(2,3,second)],
    [[0,2,4,5,3,1]],[[null,0]],[bound(0,0,2),bound(1,3,1)])
  const pair=(x,y)=>[arc(0,x),arc(Math.PI/2,y,true)]
  compare(pair(a,a+step),gap,{touch,overlap})
  compare(pair(a,a),touch,{gap,overlap})
  compare(pair(a+step,a),overlap,{gap,touch})
})

test('an in-tolerance angular proxy cannot hide or invent a crossing with a line',()=>{
  const raw=end=>[arc(0,end),[0,a,0,2,a]]
  const d=1n<<80n, ends=[[0,1,d],[2n*d,1,d]]
  const cut=[0,1,d,1,0,d*d-1n] // (sqrt(d^2-1)/d, 1/d)
  const separate=graph([[1,0],tip(n-1n),...ends],[edge(0,1,half(0,1)),edge(2,3,use(1))],
    [[0,1],[2,3]],[[null,0,1]],[bound(0,0,1)])
  const crossing=graph([[1,0],tip(n+1n),...ends,cut],
    [edge(0,4,half(0,1)),edge(4,1,half(0,1)),edge(2,4,use(1)),edge(4,3,use(1))],
    [[0,5,4,2,3,6,7,1]],[[null,0]],[bound(0,0,1)])
  compare(raw(a+step),crossing,{separate})
  compare(raw(a-step),separate,{crossing})
})
