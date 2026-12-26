import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyCorrespondence} from './algebraic-audit-correspondence-proof.mjs'

const point=(x,y,w=1)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})
const arc=(radius,start,end)=>({
  center:[0,0,0],radius,clockwise:start>end,
  startAngle:start*Math.PI/180,endAngle:end*Math.PI/180,
  startAngleDegrees:start,endAngleDegrees:end,
})
const use=(source,half,reverse=false)=>({source,half,reverse})
const edge=(from,to,...uses)=>({from,to,uses})

// P and Q are at 22.5 and 67.5 degrees. Approximate tan(pi/16) =
// sqrt(4 + 2 sqrt(2)) - 1 - sqrt(2) to within 3/S, then put both
// proxies exactly on the circle by rational half-angle substitution.
function proxies(radius) {
  const S=1n<<400n
  function root(n) {
    let a=4n*S
    while (a*a>n) a=(a+n/a)/2n
    return a
  }
  const b=root(2n*S*S),t=root(4n*S*S+2n*S*b)-S-b
  const x=radius*(S*S-t*t),y=radius*2n*S*t,w=S*S+t*t
  return [point(x,y,w),point(y,x,w)]
}

function check(raw,parts,expected,options) {
  const sources=raw.map(row=>{
    if (!Array.isArray(row)) return row
    const [x,y,bulge,u,v]=row
    return {start:[x,y,0],end:[u,v,0],bulge}
  })
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources,...parts}
  const evidence=JSON.parse(JSON.stringify(auditNetwork(raw,graph,options)))
  assert.deepEqual(evidence.correspondence,expected)
  verifyCorrespondence(raw,graph,evidence)
  return {raw,graph,evidence}
}

// Keep all the other proofs and the routes intact. Only the independent
// verifier sees the damaged records, each starting from a valid control.
function reject({raw,graph,evidence},mutations) {
  for (const mutate of mutations) {
    const bad=structuredClone(evidence)
    mutate(bad.correspondence)
    assert.throws(()=>verifyCorrespondence(raw,graph,bad),Error,String(mutate))
  }
}

test('reversed coincident arcs tighten both tips and the adjoining full-circle atoms',()=>{
  const [p,q]=proxies(10n)
  const raw=[
    {center:[0,0,0],radius:10,clockwise:true},
    {center:[0,0,0],radius:10,clockwise:false,startAngle:Math.PI/8,endAngle:3*Math.PI/8},
    arc(10,67.5,22.5),arc(10,382.5,427.5),
  ]
  // P has tips 0/3/4 at 96/192/192 bits, Q has 1/2/5 at 96/384/384.
  // The first strongest tips are 3 and 2. P controls the shared edge
  // even though its tip index is higher. Edges 0 and 2 belong only
  // to the full circle.
  const record=check(raw,{
    points:[q,point(10,0),point(-10,0),p],
    angleBounds:[
      {source:1,start:3,end:0,bits:96,startExact:false,endExact:false},
      {source:2,start:0,end:3,bits:192,startBits:384,endBits:192,startExact:false,endExact:false},
      {source:3,start:3,end:0,bits:192,startBits:192,endBits:384,startExact:false,endExact:false},
    ],
    edges:[
      edge(3,1,use(0,0)),edge(2,1,use(0,1,true)),edge(0,2,use(0,0,true)),
      edge(3,0,use(1,1),use(2,0,true),use(3,1),use(0,0,true)),
    ],
    walks:[[1,6,4,2],[0,3,5,7]],faces:[{shell:null,holes:[1]},{shell:0,holes:[]}],
  },{
    routes:[{source:0,path:[5,7,0,3]},{source:1,path:[6]},{source:2,path:[7]},{source:3,path:[6]}],
    vertices:[{id:0,tip:2},{id:3,tip:3}],
    edges:[{edge:0,tip:3},{edge:2,tip:2},{edge:3,tip:3}],
    upper:{mantissa:'5',exponent:-188}, // 8 * 10 * 2^-192
  })
  const loose={mantissa:'5',exponent:-92}
  assert.deepEqual(record.evidence.displacement.unionUpper,loose)
  reject(record,[
    c=>c.vertices[0].tip=1,
    c=>c.vertices[1].tip=4,
    c=>c.vertices.reverse(),
    c=>c.vertices.pop(),
    c=>c.edges[2].tip=2, // tighter endpoint, unchanged network maximum
    c=>c.edges[1].tip=3, // global maximum on an unrelated atom
    c=>c.edges[0].tip=4, // same point and precision, later proof
    c=>c.vertices[0].tip=c.edges[1].tip=5, // consistently take the later tie at Q
    c=>c.edges.splice(1,1),
    c=>c.edges.splice(1,0,{edge:1,tip:2}),
    c=>c.edges.reverse(),
    c=>c.upper=loose,
    c=>c.upper.exponent--,
    c=>c.upper={mantissa:'10',exponent:-189},
    // Even a consistent substitution of the weaker proof must fail.
    c=>{c.vertices[1].tip=c.edges[0].tip=c.edges[2].tip=0;c.upper=loose},
  ])
})

test('complementary mixed precisions tighten an atom beyond either source bound',()=>{
  // Rotate P and Q by half a turn. The forward source wins at P,
  // the reverse source wins at Q. Neither arc alone beats 96 bits.
  const raw=[arc(7,202.5,247.5),arc(7,247.5,202.5)]
  const record=check(raw,{
    points:proxies(7n).map(({x,y,w})=>point(-BigInt(x),-BigInt(y),w)),
    angleBounds:[
      {source:0,start:0,end:1,bits:96,startBits:384,endBits:96,startExact:false,endExact:false},
      {source:1,start:1,end:0,bits:96,startBits:192,endBits:96,startExact:false,endExact:false},
    ],
    edges:[edge(0,1,use(0,0),use(1,1,true))],
    walks:[[0,1]],faces:[{shell:null,holes:[0]}],
  },{
    routes:[{source:0,path:[0]},{source:1,path:[1]}],
    vertices:[{id:0,tip:0},{id:1,tip:2}],
    edges:[{edge:0,tip:2}],upper:{mantissa:'7',exponent:-189},
  })
  assert.deepEqual(record.evidence.displacement.arcs,[
    {source:0,upper:{mantissa:'7',exponent:-93}},
    {source:1,upper:{mantissa:'7',exponent:-93}},
  ])
  reject(record,[
    c=>c.edges[0].tip=0,
    c=>c.edges[0].tip=1,
    c=>{c.edges[0].tip=0;c.upper.exponent=-381},
  ])
})

test('a bulge alone spans two moving cuts and breaks equal bounds by angle index',()=>{
  // On the 1/8 grid, the clockwise bulge -1/2 runs from (-7,24)
  // through north, Q, P to east. The trims stop on either side of PQ.
  const [p,q]=proxies(25n),r=25/8
  const raw=[[-7/8,3,-0.5,r,0],arc(r,67.5,90),arc(r,0,22.5)]
  const record=check(raw,{
    exponent:-3,points:[p,point(0,25),q,point(25,0),point(-7,24)],
    angleBounds:[
      {source:1,start:2,end:1,bits:192,startExact:false,endExact:true},
      {source:2,start:3,end:0,bits:192,startExact:true,endExact:false},
    ],
    edges:[
      edge(0,2,{source:0,reverse:true}),edge(1,4,{source:0,reverse:true}),
      edge(1,2,{source:0,reverse:false},use(1,1,true)),
      edge(0,3,{source:0,reverse:false},use(2,1,true)),
    ],
    walks:[[3,4,1,6,7,0,5,2]],faces:[{shell:null,holes:[0]}],
  },{
    routes:[{source:0,path:[3,4,1,6]},{source:1,path:[5]},{source:2,path:[7]}],
    vertices:[{id:0,tip:3},{id:2,tip:0}],
    edges:[{edge:0,tip:0},{edge:2,tip:0},{edge:3,tip:3}],
    upper:{mantissa:'25',exponent:-192},
  })
  reject(record,[
    c=>c.edges[0].tip=3, // same bound, smaller vertex ID, larger tip
    c=>c.edges[1].tip=1, // exact north
    c=>c.edges.shift(),
    c=>c.edges[2].edge=2,
    c=>c.vertices.splice(1,0,{id:1,tip:1}),
    c=>c.upper.mantissa='24',
  ])
})

test('the largest physical bound survives underflow across radii and precisions',()=>{
  // In units of 2^-1170 the three bounds are 8, 9 and 13 * 2^-111.
  // The winner has neither the largest radius nor the fewest bits.
  const raw=[Number.MIN_VALUE,9*2**-981,13*2**-900].map(r=>arc(r,0,22.5))
  const record=check(raw,{
    exponent:-1074,
    points:[1n,9n<<93n,13n<<174n].flatMap(r=>[point(r,0),proxies(r)[0]]),
    angleBounds:[96,192,384].map((bits,source)=>({
      source,start:2*source,end:2*source+1,bits,startExact:true,endExact:false,
    })),
    edges:[edge(0,1,use(0,1)),edge(2,3,use(1,1)),edge(4,5,use(2,1))],
    walks:[[0,1],[2,3],[4,5]],faces:[{shell:null,holes:[0,1,2]}],
  },{
    routes:[{source:0,path:[0]},{source:1,path:[2]},{source:2,path:[4]}],
    vertices:[{id:1,tip:1},{id:3,tip:3},{id:5,tip:5}],
    edges:[{edge:0,tip:1},{edge:1,tip:3},{edge:2,tip:5}],
    upper:{mantissa:'9',exponent:-1170},
  })
  reject(record,[
    c=>c.upper={mantissa:'0',exponent:0},
    c=>c.upper={mantissa:'1',exponent:-1167},
    c=>c.upper={mantissa:'13',exponent:-1281},
    c=>c.edges[2].tip=3,
  ])
})

test('exact ends and fixed edges have no entries and require canonical zero',()=>{
  const raw=[[1,0,0,1,0],arc(1,0,180),[-1,0,0,1,0]]
  const record=check(raw,{
    points:[point(1,0),point(-1,0)],
    angleBounds:[{source:1,start:0,end:1,bits:96,startExact:true,endExact:true}],
    edges:[edge(0,1,use(1,1)),edge(1,0,{source:2,reverse:false})],
    walks:[[0,2],[1,3]],faces:[{shell:null,holes:[1]},{shell:0,holes:[]}],
  },{
    routes:[{source:1,path:[0]},{source:2,path:[2]}],
    vertices:[],edges:[],upper:{mantissa:'0',exponent:0},
  },{closed:true})
  reject(record,[
    c=>c.vertices.push({id:0,tip:0}),
    c=>c.edges.push({edge:0,tip:1}),
    c=>c.upper.exponent=-1,
    c=>c.upper.mantissa='1',
  ])
})
