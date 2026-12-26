import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditRegion} from './algebraic-audit-region.mjs'

const a=2**-80
const point=(x,y,w=1)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})
// Half-angle tangent 1/q puts the proxy exactly on the integer-grid circle.
const proxy=(r,q)=>point(r*(q*q-1n),2n*r*q,q*q+1n)
const circle=(radius,clockwise)=>({center:[0,0,0],radius,clockwise})
const arc=(r,startAngle,endAngle,cw)=>({...circle(r,cw),startAngle,endAngle})
const bound=(source,start,end,startExact=false,endExact=false)=>
  ({source,start,end,startExact,endExact,bits:96})
const use=(source,half,reverse=false)=>({source,half,reverse})
const edge=(from,to,...uses)=>({from,to,uses})

function sample(operation,sources,split,graph,filledFaces,loops) {
  const operands=[
    {fillRule:'nonzero',curves:sources.slice(0,split)},
    {fillRule:'evenodd',curves:sources.slice(split)},
  ]
  const network={schema:'kjdraw.algebraic-network.v1',sources:structuredClone(sources),...graph}
  const result={schema:'kjdraw.algebraic-network-region.v1',operation,network,filledFaces,loops,
    operands:operands.map(({fillRule,curves})=>({fillRule,count:curves.length}))}
  return {request:{operation,operands},result}
}

function check({request,result},windings,boundary,orbits,joins,vertices,upper) {
  const proof=auditRegion(request,result)
  assert.deepEqual(proof.windings,windings)
  assert.deepEqual(proof.filledFaces,result.filledFaces)
  assert.deepEqual(proof.boundary,boundary)
  assert.equal(proof.orbits,orbits)
  assert.deepEqual(proof.joins,joins)
  assert.deepEqual(proof.network.correspondence.vertices,vertices)
  assert.deepEqual(proof.network.correspondence.upper,upper)
  assert.deepEqual(proof.boundaryUpper,{mantissa:'0',exponent:0})
}

// R(1) -> P(3) -> Q(0) -> L(2) -> R is CCW. Each operand splits its
// circle at P and Q, in opposite senses. Both long arcs cross both seams.
function coincident(operation,{exponent=0,offset=0n,split=2}={}) {
  const r=3*2**exponent,q=(1n<<80n)+offset
  const sources=[arc(r,a,2*a,false),arc(r,2*a,a,false),
    arc(r,2*a,a,true),arc(r,a,2*a,true)]
  const selected=operation==='intersection'||operation==='union'
  return sample(operation,sources,split,{
    exponent,points:[proxy(3n,q),point(3,0),point(-3,0),proxy(3n,2n*q)],
    angleBounds:[bound(0,3,0),bound(1,0,3),bound(2,0,3),bound(3,3,0)],
    edges:[
      edge(3,1,use(3,0),use(1,1,true)),
      edge(2,1,use(1,0),use(3,1,true)),
      edge(0,2,use(3,0,true),use(1,1)),
      edge(0,3,use(0,1,true),use(2,0)),
    ],
    walks:[[1,7,4,2],[0,3,5,6]],
    faces:[{shell:null,holes:[1]},{shell:0,holes:[]}],
  },selected?[1]:[],selected?[[4,2,1,7]]:[])
}

test('opposite operands share two moving joins and the arc between them',()=>{
  const vertices=[{id:0,tip:1},{id:3,tip:0}]
  const joins=[{id:0,incoming:7,outgoing:4},{id:3,incoming:1,outgoing:7}]
  // Move both proxies to either side of their targets. Even at the
  // subnormal scale the network bound is positive as a binary rational.
  for (const exponent of [0,-1074]) for (const offset of [-(1n<<60n),1n<<60n]) {
    const upper={mantissa:'3',exponent:exponent-93}
    for (const op of ['intersection','union'])
      check(coincident(op,{exponent,offset}),[[0,0],[1,-1]],[1,2,4,7],1,joins,vertices,upper)
    for (const op of ['difference','xor'])
      check(coincident(op,{exponent,offset}),[[0,0],[1,-1]],[],0,[],vertices,upper)
  }
})

// A runs clockwise on radius 5 and retraces Q(0) <-> E(1) on radius 3.
// B is a single CCW circle of radius 3. Only A supplies the moving cut Q
// on B, and only B traverses the adjacent W(5) -> Q atom.
function nested(operation,filledFaces,loops) {
  const sources=[arc(5,0,a,true),arc(5,a,0,true),
    arc(3,-a,0,false),arc(3,0,-a,true),circle(3,false)]
  const q=1n<<81n
  return sample(operation,sources,4,{
    exponent:0,points:[proxy(3n,-q),point(3,0),point(-5,0),proxy(5n,q),point(5,0),point(-3,0)],
    angleBounds:[bound(0,4,3,true),bound(1,3,4,false,true),
      bound(2,0,1,false,true),bound(3,1,0,true)],
    edges:[
      edge(4,2,use(0,1)),
      edge(5,0,use(4,0)),
      edge(3,4,use(1,0)),
      edge(1,0,use(3,1),use(2,0,true),use(4,0,true)),
      edge(3,2,use(0,0,true)),
      edge(1,5,use(4,1)),
    ],
    walks:[[0,9,4],[5,8,1],[6,3,11],[2,7,10]],
    faces:[{shell:null,holes:[0]},{shell:1,holes:[2]},{shell:3,holes:[]}],
  },filledFaces,loops)
}

test('a retraced inner cut is internal, a CCW join or a clockwise hole join',()=>{
  const outer={id:3,incoming:5,outgoing:8}
  const inner={id:0,incoming:2,outgoing:7}
  const hole={id:0,incoming:6,outgoing:3}
  const windings=[[0,0],[-1,0],[-1,1]]
  const vertices=[{id:0,tip:4},{id:3,tip:1}]
  const upper={mantissa:'5',exponent:-93}
  check(nested('union',[1,2],[[8,1,5]]),windings,[1,5,8],1,[outer],vertices,upper)
  check(nested('intersection',[2],[[7,10,2]]),windings,[2,7,10],1,[inner],vertices,upper)
  check(nested('difference',[1],[[8,1,5],[6,3,11]]),
    windings,[1,3,5,6,8,11],2,[hole,outer],vertices,upper)
})

test('a moving split on a retraced interior semicircle contributes no boundary join',()=>{
  // B returns along a single bulge. Both sides of each split arc belong
  // to the same filled face, so the only boundary is A's fixed circle.
  const sources=[circle(5,false),arc(3,0,a,false),arc(3,a,Math.PI,false),
    {start:[-3,0,0],end:[3,0,0],bulge:-1}]
  const row=sample('union',sources,1,{
    exponent:0,points:[proxy(3n,1n<<81n),point(-5,0),point(5,0),point(3,0),point(-3,0)],
    angleBounds:[bound(1,3,0,true),bound(2,0,4,false,true)],
    edges:[
      edge(1,2,use(0,0)),edge(2,1,use(0,1)),
      edge(3,0,use(1,1),{source:3,reverse:true}),
      edge(0,4,{source:3,reverse:true},use(2,1)),
    ],
    walks:[[0,2],[1,3],[4,6,7,5]],
    faces:[{shell:null,holes:[1]},{shell:0,holes:[2]}],
  },[1],[[0,2]])
  check(row,[[0,0],[1,0]],[0,2],1,[],[{id:0,tip:1}],{mantissa:'3',exponent:-93})
})

test('a diameter selects just one of two moving cuts on the same circle',()=>{
  // A is the whole CCW disk. B follows its upper arc clockwise through
  // P(3) and returns on the diameter. Q(0) splits only the lower arc.
  const sources=[arc(1,a,-a,false),arc(1,-a,a,false),
    arc(1,Math.PI,a,true),arc(1,a,0,true),{start:[1,0,0],end:[-1,0,0],bulge:0}]
  const q=1n<<81n
  const graph={
    exponent:0,points:[proxy(1n,-q),point(1,0),point(-1,0),proxy(1n,q)],
    angleBounds:[bound(0,3,0),bound(1,0,3),bound(2,2,3,true),bound(3,3,1,false,true)],
    edges:[
      edge(1,3,use(1,1),use(3,0,true)),
      edge(0,2,use(0,0,true)),
      edge(3,2,use(0,1),use(2,0,true)),
      edge(0,1,use(1,0)),
      edge(1,2,{source:4,reverse:false}),
    ],
    walks:[[1,7,2,5],[0,4,9],[3,6,8]],
    faces:[{shell:null,holes:[0]},{shell:1,holes:[]},{shell:2,holes:[]}],
  }
  const pJoin={id:3,incoming:0,outgoing:4},qJoin={id:0,incoming:3,outgoing:6}
  const windings=[[0,0],[1,-1],[1,0]]
  const vertices=[{id:0,tip:1},{id:3,tip:0}]
  const upper={mantissa:'1',exponent:-93}
  check(sample('intersection',sources,2,graph,[1],[[4,9,0]]),
    windings,[0,4,9],1,[pJoin],vertices,upper)
  check(sample('difference',sources,2,graph,[2],[[6,8,3]]),
    windings,[3,6,8],1,[qJoin],vertices,upper)
  check(sample('union',sources,2,graph,[1,2],[[0,4,3,6]]),
    windings,[0,3,4,6],1,[qJoin,pJoin],vertices,upper)
})

test('a stationary boundary still requires all split arcs in connected order',()=>{
  const {request,result}=coincident('intersection')
  auditRegion(request,result)
  const submit=loop=>auditRegion(request,{...result,loops:[loop]})
  assert.throws(()=>submit([4,2,1]),/open region loop/)
  assert.throws(()=>submit([4,2,7,1]),/disconnected region loop/)
  assert.throws(()=>submit([4,2,1,6]),/oriented boundary/)
  result.network.edges[3].uses.pop()
  assert.throws(()=>auditRegion(request,result),/missing or extra coincident use/)
})

test('an interior split cannot be reported as a boundary or given the wrong hole sense',()=>{
  const outer=[8,1,5],inner=[2,7,10]
  for (const row of [nested('union',[1,2],[inner]),nested('difference',[1],[outer,inner])])
    assert.throws(()=>auditRegion(row.request,row.result),/oriented boundary/)
})

test('a common proxy cannot close two different true phases',()=>{
  const {request,result}=coincident('union')
  // The displaced angle is still well within the 96-bit proxy tolerance.
  const changed=a*(1+Number.EPSILON)
  request.operands[0].curves[0].startAngle=changed
  result.network.sources[0].startAngle=changed
  assert.throws(()=>auditRegion(request,result),/same-circle angular order/)
})

test('globally balanced coincident arcs cannot close each other across operands',()=>{
  // Transfer the long CCW arc from A to B. The graph, directed uses and
  // empty XOR loops are unchanged, but P and Q now have opposite residues.
  const {request,result}=coincident('xor',{split:1})
  assert.throws(()=>auditRegion(request,result),/open directed operand/)
})
