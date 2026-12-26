import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'

// Hand-built certificates. Coordinates are 2^exponent * (x+u√r, y+v√r)/w.
const point=(x,y,w=1,u=0,v=0,r=0)=>({
  x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),
})
const use=(source,reverse=false)=>({source,reverse})
const edge=(from,to,...uses)=>({from,to,uses})
function graph(raw,fields={}) {
  const sources=raw.map(row=>{
    if (!Array.isArray(row)) return structuredClone(row)
    const [x,y,bulge,a,b]=row
    return {start:[x,y,0],end:[a,b,0],bulge}
  })
  return {schema:'kjdraw.algebraic-network.v1',exponent:0,sources,
    points:[],edges:[],walks:[],faces:[{shell:null,holes:[]}],...fields}
}
function single(raw,points,uses=[use(0)]) {
  return graph(raw,{points,edges:[edge(0,1,...uses)],walks:[[0,1]],faces:[{shell:null,holes:[0]}]})
}

test('empty network has just the unbounded face and no geometric evidence',()=>{
  const g=graph([])
  const result=auditNetwork([],g)
  assert.deepEqual(result.topology,{vertices:0,edges:0,halfEdges:0,walks:0,faces:1,components:0})
  assert.deepEqual([result.uses,result.supports,result.pairs,result.contacts,result.tangencies],[0,0,0,0,0])
  assert.deepEqual(result.sections,{exterior:[],witnesses:[]})
  assert.deepEqual(result.angles,[])
  assert.deepEqual(result.displacement,{arcs:[],unionUpper:{mantissa:'0',exponent:0}})
  assert.throws(()=>auditNetwork([],{...g,schema:'unknown'}),/network schema or exponent/)
  assert.throws(()=>auditNetwork([],{...g,faces:[]}),/network shape or size/)
  assert.throws(()=>auditNetwork([],{...g,faces:[{shell:0,holes:[]}]}),/unbounded face/)
  assert.throws(()=>auditNetwork([],{...g,points:[point(0,0)]}),/extraneous vertex/)
  assert.throws(()=>auditNetwork([],{...g,angleBounds:[{}]}),/angle bounds count/)
})

test('only closed straight zero chords disappear, preserving original source indices',()=>{
  const closed={closed:true}, zero=[0,0,0,0,0], arc=[0,0,1,0,0]
  assert.throws(()=>auditNetwork([zero],graph([zero])),/zero chord/)
  assert.throws(()=>auditNetwork([arc],graph([arc]),closed),/zero chord/)
  assert.deepEqual(auditNetwork([zero],graph([zero]),closed),auditNetwork([],graph([])))

  const raw=[zero,[0,0,0,1,0],[1,0,0,1,0],[1,0,0,0,0]]
  const g=single(raw,[point(0,0),point(1,0)],[use(1),use(3,true)])
  const {vertices,edges,uses,supports}=auditNetwork(raw,g,closed)
  assert.deepEqual([vertices,edges,uses,supports],[2,1,2,1])
  g.edges[0].uses[0].source=0
  assert.throws(()=>auditNetwork(raw,g,closed),/unknown source/)
  g.edges[0].uses[0].source=1
  g.sources[2].end[0]=2
  assert.throws(()=>auditNetwork(raw,g,closed),/segment source mismatch/)
})

test('grid exponent and integer limits are inclusive, malformed coordinates fail',()=>{
  const raw=[[0,0,0,1,0]], scale=1n<<4096n
  for (const [exponent,end] of [[-4096,point(scale,0)],[4096,point(1,0,scale)]]) {
    const g=single(raw,[point(0,0),end])
    g.exponent=exponent
    assert.equal(auditNetwork(raw,g).gridExponent,Math.min(0,exponent))
  }
  const digits='1'+'0'.repeat(16383)
  const g=single(raw,[point(0,0),point(digits,0,digits)])
  assert.equal(auditNetwork(raw,g).edges,1)
  for (const exponent of [-4097,4097,0.5])
    assert.throws(()=>auditNetwork(raw,{...g,exponent}),/network schema or exponent/)
  for (const x of [digits+'0','1.0','+1',' 1','1e0','',1]) {
    g.points[1]={...point(1,0),x}
    assert.throws(()=>auditNetwork(raw,g),/invalid integer/)
  }
  for (const invalid of [{w:'0'},{w:'-1'},{r:'-1'}]) {
    g.points[1]={...point(1,0),...invalid}
    assert.throws(()=>auditNetwork(raw,g),/invalid point/)
  }
})

test('matching source records cannot bypass coordinate or bulge limits',()=>{
  function audit(x,k) {
    const raw=[[x,0,k,1e9,0]]
    return auditNetwork(raw,single(raw,[point(x,0),point(1e9,0)]))
  }
  assert.equal(audit(-1e9,-1e6).uses,1)
  assert.throws(()=>audit(-1e9-1,0),/invalid coordinate/)
  assert.throws(()=>audit(-1e9,1e6+1),/segment source mismatch/)
})

test('source and graph sizes are checked before reconstructing geometry',()=>{
  const raw=Array(512).fill([0,0,0,1,0])
  const g=single(raw,[point(0,0),point(1,0)],raw.map((_,i)=>use(i)))
  assert.equal(auditNetwork(raw,g).uses,512)
  const extra=[...raw,raw[0]]
  assert.throws(()=>auditNetwork(extra,graph(extra)),/network shape or size/)
  assert.throws(()=>auditNetwork(raw,{...g,walks:[[0],[1],[0]]}),/network shape or size/)
  assert.throws(()=>auditNetwork(raw,{...g,faces:Array(3).fill(g.faces[0])}),/network shape or size/)

  // An invalid first integer stops decoding immediately after the size checks.
  for (const field of ['points','edges']) {
    const probe=graph([],{points:[point('?',0)]})
    const entry=field==='points'?point('?',0):edge(0,1,use(0))
    probe[field]=Array(16384).fill(entry)
    assert.throws(()=>auditNetwork([],probe),/invalid integer/,field)
    probe[field].push(entry)
    assert.throws(()=>auditNetwork([],probe),/network shape or size/,field)
  }
})

test('expanded circle spans and point incidences have separate work limits',()=>{
  const circles=Array(256).fill({center:[0,0,0],radius:1,clockwise:false})
  function probe(rows,n) {
    return auditNetwork(rows,graph(rows,{points:Array(n).fill(point('?',0))}))
  }
  assert.throws(()=>probe(circles,1),/invalid integer/)
  assert.throws(()=>probe([...circles,[0,0,0,1,0]],1),/incidence budget/)
  const rows=circles.slice(0,250) // 500 spans × 6000 points = 3,000,000
  assert.throws(()=>probe(rows,6000),/invalid integer/)
  assert.throws(()=>probe(rows,6001),/incidence budget/)
})

test('400 overlapping segments give 100000 uses of 499 edges, one more exceeds budget',()=>{
  // Starts cover 0..249 and ends cover 250..499. Extending the first
  // segment by one uses an existing cut, leaving all 499 edges unchanged.
  const raw=Array.from({length:400},(_,i)=>[i%250,0,0,i%250+250,0])
  const points=Array.from({length:500},(_,x)=>point(x,0))
  const edges=points.slice(1).map((_,i)=>edge(i,i+1))
  for (const [i,[lo,,,hi]] of raw.entries()) {
    const entry=use(i)
    for (let x=lo;x<hi;x++) edges[x].uses.push(entry)
  }
  const forward=edges.map((_,i)=>2*i)
  const walks=[[...forward,...forward.map(h=>h+1).reverse()]]
  const g=graph(raw,{points,edges,walks,faces:[{shell:null,holes:[0]}]})
  assert.equal(auditNetwork(raw,g).uses,100000)
  raw[0][3]=251
  g.sources[0].end[0]=251
  edges[250].uses.push(use(0))
  assert.throws(()=>auditNetwork(raw,g),/use budget/)
})

test('equivalent square and nonsquare radicals preserve a quarter-circle crossing',()=>{
  const raw=[{center:[2,-1,0],radius:1,clockwise:false,startAngle:0,endAngle:Math.PI/2},[2,-1,0,4,1]]
  const arc={...use(0),half:1}, crossing=point(4,-2,2,1,1,2)
  const g=graph(raw,{
    points:[point(3,-1),point(2,0),point(2,-1),point(4,1),crossing],
    edges:[edge(0,4,arc),edge(4,1,arc),edge(2,4,use(1)),edge(4,3,use(1))],
    walks:[[0,5,4,2,3,6,7,1]],faces:[{shell:null,holes:[0]}],
    angleBounds:[{source:0,start:0,end:1,bits:6144,startExact:true,endExact:true}],
  })
  const result=auditNetwork(raw,g)
  assert.deepEqual([result.vertices,result.edges,result.pairs,result.contacts,result.tangencies],[5,4,1,1,0])
  assert.deepEqual(result.angles.map(a=>a.evidence.octant),[0,2])
  // The contact is (2,-1) + (1,1)√2/2. Replace √2/2 by 2√18/12.
  const d=1n<<180n
  g.points[0]=point(0,2,1,1,-1,9)
  g.points[1]=point(2,0,1,22,-10,0)
  g.points[4]=point(24n*d,-12n*d,12n*d,2n*d,2n*d,18)
  assert.deepEqual(auditNetwork(raw,g),result)
  assert.throws(()=>auditNetwork(raw,{...g,points:[...g.points,crossing]}),/duplicate vertex/)
  g.points[4].y=String(-12n*d+1n)
  assert.throws(()=>auditNetwork(raw,g),/missing cross-support contact/)
})

// Rational unit-circle point at angle 2 atan(2^-k).
function tip(k) {
  const q=1n<<k
  return point(q*q-1n,2n*q,q*q+1n)
}

test('mixed precisions apply to their own endpoints and report the larger error bound',()=>{
  const raw=[{center:[0,0,0],radius:1,clockwise:false,startAngle:2**-300,endAngle:2**-100}]
  const g=single(raw,[tip(300n),tip(100n)],[{...use(0),half:1}])
  function audit(extra) {
    g.angleBounds=[{source:0,start:0,end:1,bits:96,startExact:false,endExact:false,...extra}]
    return auditNetwork(raw,g)
  }
  const result=audit({startBits:192,endBits:96})
  assert.deepEqual(result.angles.map(a=>a.evidence.bits),[192,96])
  assert.deepEqual(result.displacement.unionUpper,{mantissa:'1',exponent:-93})
  assert.throws(()=>audit({startBits:96,endBits:192}),/angular proxy error/)
  for (const extra of [{startBits:192},{startBits:96,endBits:96},{startBits:192,endBits:384}])
    assert.throws(()=>audit(extra),/endpoint precisions/)
})

test('tiny arcs use the last dyadic section or a strict rational mediant after exhaustion',()=>{
  const raw=[{center:[0,0,0],radius:1,clockwise:false,startAngle:0,endAngle:2**-100}]
  function audit(k,bits=96) {
    const g=single(raw,[point(1,0),tip(k)],[{...use(0),half:1}])
    g.angleBounds=[{source:0,start:0,end:1,bits,startExact:true,endExact:false}]
    return auditNetwork(raw,g)
  }
  // The x gap to the seam is 2/(2^(2k)+1). Only the first gap admits
  // a strict interior multiple of 2^-32768. Both proxies fit the 96-bit disk.
  const result=audit(16384n)
  assert.deepEqual(result.displacement.unionUpper,{mantissa:'1',exponent:-93})
  const [section]=result.sections.witnesses, scale=1n<<32768n
  assert.deepEqual([section.axis,section.numerator,section.denominator],['x',String(scale-1n),String(scale)])
  // Between (q²-1)/(q²+1) and 1/1 the unreduced mediant is q²/(q²+2).
  const k=16385n, q=1n<<k
  const [fallback]=audit(k).sections.witnesses
  const n=BigInt(fallback.numerator), d=BigInt(fallback.denominator)
  assert.equal(fallback.axis,'x')
  assert.equal(d,q*q+2n)
  assert.ok((q*q-1n)*d<n*(q*q+1n) && n<d)
  assert.throws(()=>audit(90n),/angular proxy error/)
  for (const bits of [95,97,6145,12288])
    assert.throws(()=>audit(100n,bits),/invalid angle bound/)
})
