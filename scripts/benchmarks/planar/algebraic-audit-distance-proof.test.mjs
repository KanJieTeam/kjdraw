import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'

const point=(x,y,w=1,u=0,v=0,r=0)=>({
  x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),
})
const arc=(x,radius,startAngle,endAngle)=>({
  center:[x,0,0],radius,startAngle,endAngle,clockwise:startAngle>endAngle,
})
const bound=(source,bits,startExact,endExact)=>({
  source,bits,start:2*source,end:2*source+1,startExact,endExact,
})
const zero={mantissa:'0',exponent:0}
const verify=({raw,graph,evidence})=>verifyDisplacement(raw,graph,evidence)

// Emit JSON samples for disjoint upper arcs and isolated segments.
// Only the new proof is run on the mutations.
function sample(raw,points,angleBounds,exponent=0) {
  const sources=raw.map(row=>Array.isArray(row) ?
    {start:[row[0],row[1],0],end:[row[3],row[4],0],bulge:row[2]} : row)
  const edges=raw.map((row,source)=>{
    const use={source,reverse:false}
    if (!Array.isArray(row)) use.half=Number(!row.clockwise)
    return {from:2*source,to:2*source+1,uses:[use]}
  })
  const walks=edges.map(({from,to})=>[from,to])
  const graph={schema:'kjdraw.algebraic-network.v1',exponent,sources,points,angleBounds,
    edges,walks,faces:[{shell:null,holes:[...walks.keys()]}]}
  const record=JSON.parse(JSON.stringify({raw,graph,evidence:auditNetwork(raw,graph)}))
  verify(record)
  return record
}

function reject(record,mutations,why) {
  for (const mutate of mutations) {
    const bad=structuredClone(record)
    mutate(bad.evidence,bad.graph,bad.raw)
    assert.throws(()=>verify(bad),why,String(mutate))
  }
}

test('no angle sources give an empty arc list and canonical zero',()=>{
  sample([],[],undefined)
  const row=sample([[0,0,0,1,0]],[point(0,0),point(1,0)],[])
  assert.deepEqual(row.evidence.displacement,{arcs:[],unionUpper:zero})
  reject(row,[
    e=>e.displacement.unionUpper.exponent--,
    e=>e.displacement.arcs.push({source:0,upper:zero}),
    e=>e.angles.push({}),
  ],/displacement/)
})

// At a large translation even the entire circle may round to its center.
// Encode the unit-circle point (q²-1,2q)/(q²+1) on an unrelated graph grid.
function translated(r,e,exponent) {
  const cx=123456789,cy=-37,row=arc(cx,Number(r)*2**e,0,2**-100)
  row.center[1]=cy
  function place(x,y,w) {
    const scale=1n<<BigInt(Math.max(e-exponent,0))
    const lift=(c,t)=>scale*((BigInt(c)*w<<BigInt(-e))+r*t)
    return point(lift(cx,x),lift(cy,y),w<<BigInt(Math.max(exponent-e,0)))
  }
  const q=1n<<101n
  return sample([row],[place(1n,0n,1n),place(q*q-1n,2n*q,q*q+1n)],
    [bound(0,96,true,false)],exponent)
}

test('physical bounds survive subnormals and both extreme graph exponents',()=>{
  for (const [r,e,grid,mantissa,exponent] of [
    [1n,-1074,4096,'1',-1167],
    [6n,-1074,-4096,'3',-1166],
    [(1n<<52n)-1n,-1074,0,'4503599627370495',-1167],
    [1n,-1022,-1,'1',-1115],
    [(1n<<52n)+1n,-52,12,'4503599627370497',-145],
  ]) {
    const record=translated(r,e,grid),upper={mantissa,exponent}
    assert.deepEqual(record.evidence.displacement,{arcs:[{source:0,upper}],unionUpper:upper})
    reject(record,[
      e=>e.displacement.arcs[0].upper.exponent++,
      e=>e.displacement.unionUpper=zero,
      e=>e.displacement.unionUpper={mantissa:String(2n*BigInt(mantissa)),exponent:exponent-1},
      (e,g)=>{g.exponent+=grid>0?-1:1;e.gridExponent=g.exponent},
      (e,g,raw)=>raw[0].radius*=2,
    ],/displacement/)
  }
})

test('translated rational proxies can use a square radical but cannot hide an irrational term',()=>{
  const record=translated(5n,-1074,-1074)
  const p=record.graph.points[1],t=(1n<<600n)+1n
  Object.assign(p,point(BigInt(p.x)-t,BigInt(p.y)+3n*t,p.w,1,-3,t*t))
  verify(record)
  reject(record,[
    (e,g)=>g.points[1].r=String(t*t+1n),
    (e,g)=>g.points[1].v='-2',
    (e,g)=>g.points[1].w='0',
  ],/irrational proxy|proxy distance|invalid point/)
})

test('zero error binds exact degree phases to signed radical coordinates',()=>{
  const row=arc(3,2,-330*Math.PI/180,Math.PI/4)
  Object.assign(row,{center:[3,-5,0],startAngleDegrees:-330,endAngleDegrees:45})
  const record=sample([row],[point(6,-8,2,1,0,12),point(3,-5,1,1,1,2)],
    [bound(0,6144,true,true)])
  assert.deepEqual(record.evidence.displacement,{arcs:[{source:0,upper:zero}],unionUpper:zero})
  reject(record,[
    (e,g,raw)=>raw[0].startAngle=30*Math.PI/180,
    (e,g,raw)=>raw[0].endAngle+=Number.EPSILON,
    (e,g,raw)=>raw[0].startAngle=Infinity,
  ],/degree\/radian mismatch/)
  reject(record,[
    e=>e.angles[0].evidence.twelfth=5,
    e=>e.angles[1].evidence.octant=3,
    e=>e.angles[0].evidence.degrees=30,
    e=>e.angles[1].evidence.disk={},
    (e,g)=>g.points[0].u='-1',
    (e,g)=>g.points[1].r='3',
    (e,g)=>g.points[1].x='4',
    e=>e.displacement.arcs[0].upper.mantissa='1',
  ],/displacement/)
})

function mixed() {
  function tip(x,r,k) {
    const q=1n<<BigInt(k),w=q*q+1n
    return point(BigInt(x)*w+BigInt(r)*(w-2n),2n*BigInt(r)*q,w)
  }
  return sample([
    arc(0,7,0,2**-200),[9,0,0,10,0],
    arc(20,4,2**-220,2**-110),arc(30,3,2**-100,2**-200),
    arc(40,5,0,Math.PI/2),
  ],[
    point(7,0),tip(0,7,200),point(9,0),point(10,0),
    tip(20,4,220),tip(20,4,110),tip(30,3,100),tip(30,3,200),
    point(45,0),point(40,5),
  ],[
    bound(0,192,true,false),
    {...bound(2,96,false,false),startBits:192,endBits:96},
    {...bound(3,96,false,false),startBits:96,endBits:192},
    bound(4,96,true,true),
  ])
}

test('per-tip precision follows traversal and the union compares physical values',()=>{
  const record=mixed()
  const upper={mantissa:'1',exponent:-91}
  assert.deepEqual(record.evidence.displacement,{arcs:[
    {source:0,upper:{mantissa:'7',exponent:-189}},
    {source:2,upper},{source:3,upper:{mantissa:'3',exponent:-93}},
    {source:4,upper:zero},
  ],unionUpper:upper})
  reject(record,[
    e=>e.displacement.arcs.reverse(),
    e=>e.displacement.arcs.pop(),
    e=>e.displacement.arcs[1].source=1,
    e=>e.displacement.arcs[0].upper.mantissa='07',
    e=>e.displacement.unionUpper=e.displacement.arcs[2].upper,
  ],/physical bounds/)
  // Moving only the finer endpoint by ~2^-150 fits the common 96-bit
  // bound. The arc maximum stays unchanged, but the 192-bit tip must fail.
  reject(record,[(e,g)=>{
    const q=1n<<150n,w=q*q+1n
    g.points[4]=point(20n*w+4n*(w-2n),8n*q,w)
  }],/strict proxy distance/)
})

test('reversed coincident arcs can bind the same vertex at different precisions',()=>{
  const raw=[{center:[0,0,0],radius:1,clockwise:false},
    arc(0,1,0,2**-200),arc(0,1,2**-200,0)]
  const q=1n<<200n
  const use=(source,half,reverse=false)=>({source,half,reverse})
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources:raw,
    points:[point(q*q-1n,2n*q,q*q+1n),point(-1,0),point(1,0)],
    angleBounds:[
      {...bound(1,96,true,false),start:2,end:0},
      {...bound(2,192,false,true),start:0,end:2},
    ],
    edges:[
      {from:2,to:0,uses:[use(0,1),use(1,1),use(2,0,true)]},
      {from:0,to:1,uses:[use(0,1)]},{from:1,to:2,uses:[use(0,0)]},
    ],
    walks:[[0,2,4],[1,5,3]],faces:[{shell:null,holes:[1]},{shell:0,holes:[]}]}
  const evidence=auditNetwork(raw,graph)
  verifyDisplacement(raw,graph,evidence)
  assert.deepEqual(evidence.displacement.arcs,[
    {source:1,upper:{mantissa:'1',exponent:-93}},
    {source:2,upper:{mantissa:'1',exponent:-189}},
  ])
  reject({raw,graph,evidence},[
    e=>e.angles[2].evidence=e.angles[1].evidence,
    e=>e.angles[2].source=1,
    (e,g)=>g.angleBounds[1].start=1,
  ],/displacement/)
})

test('endpoint coverage, IDs, bits, turn and exactness must all match the raw graph',()=>{
  reject(mixed(),[
    e=>e.angles.reverse(),
    e=>e.angles[2]=e.angles[3],
    e=>e.angles.pop(),
    e=>e.angles[5].source=0,
    e=>e.angles[5].endpoint='start',
    e=>e.angles[2].id=5,
    e=>e.angles[2].evidence.bits=96,
    e=>e.angles[2].evidence.turn=['0','1'],
    (e,g,raw)=>raw[2].startAngle*=2,
    (e,g)=>g.angleBounds[1].startBits=384,
    (e,g)=>g.angleBounds[1].bits=192,
    (e,g)=>{g.angleBounds[1].startExact=e.angles[2].evidence.exact=true},
    (e,g)=>{g.angleBounds.pop();e.angles.splice(-2);e.displacement.arcs.pop()},
  ],/displacement/)
})

test('a refined disk uses its own precision and reserves its full uncertainty',()=>{
  // The nominal chord is 2^-93. Its shortfall and the 2^-200 phase
  // are both too small to resolve with the initial 120-bit disk.
  const q=1n<<94n
  const record=sample([arc(0,1,0,2**-200)],[point(1,0),point(q*q-1n,2n*q,q*q+1n)],
    [bound(0,96,true,false)])
  const proof=record.evidence.angles[1].evidence
  assert.equal(proof.disk.precision,240)
  proof.orderDisk=proof.disk
  const S=1n<<120n
  proof.disk={precision:120,cos:String(S),sin:'0',radius:10}
  assert.throws(()=>verify(record),/strict proxy distance/)
})

test('the Euclidean distance plus disk radius must be strictly below the bound',()=>{
  // Isolate the distance predicate with a synthetic disk. P=(21,20)/29
  // has norm one. D=(S+L)P is integral, with |D-SP|=L exactly.
  const record=translated(1n,0,0)
  const {raw,graph,evidence}=record
  raw[0].center=graph.sources[0].center=[0,0,0]
  graph.points=[point(1,0),point(21,20,29)]
  const S=1n<<120n,L=(S>>93n)-10n,t=(S+L)/29n
  assert.equal(29n*t,S+L)
  const disk=evidence.angles[1].evidence.disk
  Object.assign(disk,{cos:String(21n*t-1n),sin:String(20n*t)})
  verify(record)
  for (const step of [0n,1n]) {
    disk.cos=String(21n*t+step)
    assert.throws(()=>verify(record),/strict proxy distance/)
  }
  disk.radius=2**29
  assert.throws(()=>verify(record),/strict proxy distance/)
})
