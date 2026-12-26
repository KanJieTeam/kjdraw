import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkGraph, checkCells, checkRegionCells, checkSequenceCells } from './algebraic-graph-check.mjs'

const point = (x, y, u=0, v=0, r=0, w=1) =>
  ({ x:String(x), y:String(y), u:String(u), v:String(v), r:String(r), w:String(w) })
const edge = (from, to, ring, index, reverse=false) => ({ from, to, ring, index, reverse })
const circle = c => [[c+2,0,1],[c-2,0,1]]
const lens = { operation:'intersection', contours:[circle(0),circle(2)] }
function graph() {
  // P1 = (1, sqrt(3)), P3 = (1, -sqrt(3)), encoded with different radicands.
  return { exponent:-1,
    points:[point(4,0),point(2,0,0,2,3),point(0,0),point(2,0,0,-1,12)],
    edges:[edge(0,1,0,0),edge(1,2,1,0),edge(2,3,1,1),edge(3,0,0,1)],loops:[[0,1,2,3]] }
}

test('exact surds, equivalent radical representations, and reversed traversals', () => {
  const g = graph()
  checkGraph(lens,g)
  g.points[1] = point(4,0,0,1,48,2)
  checkGraph(lens,g)
  g.edges = g.edges.map(({from,to,ring,index}) => edge(to,from,ring,index,true))
  g.loops[0].reverse()
  checkGraph(lens,g)
})

test('a major arc with two distinct interior cuts, including a reversed line', () => {
  const req = {operation:'intersection',contours:[
    [[-1,0,2],[1,0,0]], [[-3,-1.5,0],[3,-1.5,0],[3,-3,0],[-3,-3,0]]
  ]}
  const g = { exponent:-1,points:[point(-2,-3),point(2,-3)],
    edges:[edge(0,1,0,0),edge(1,0,1,0,true)],loops:[[0,1]] }
  checkGraph(req,g)
  g.edges[0].reverse = true
  assert.throws(()=>checkGraph(req,g),/direction/)
  g.edges[0].reverse = false
  g.edges[1].reverse = false
  assert.throws(()=>checkGraph(req,g),/direction/)
})

test('touching loops may share one point but cannot be spliced into a repeated-node loop', () => {
  const req = {operation:'union',contours:[circle(0),circle(4)]}
  const g = {exponent:0,points:[point(2,0),point(-2,0),point(6,0)],
    edges:[edge(0,1,0,0),edge(1,0,0,1),edge(0,2,1,1),edge(2,0,1,0)],loops:[[0,1],[2,3]]}
  checkGraph(req,g)
  g.loops = [[0,1,2,3]]
  assert.throws(()=>checkGraph(req,g),/repeated node/)
})

test('reject altered fields, disconnected chains, non-incidence and algebraic duplicates', () => {
  const mutations = [
    [g=>g.points[1].y='1', /unexpected vertex/],
    [g=>g.points[1].u='0.0', /invalid integer/],
    [g=>g.points[1].w='0', /denominator/],
    [g=>g.points[1].r='-1', /radical/],
    [g=>g.points[1].r='3\n', /invalid integer/],
    [g=>g.points.push(point(2,0,0,1,12)), /duplicate algebraic/],
    [g=>g.points.push(point(-4,0)), /unreferenced/],
    [g=>g.edges[0].ring=2, /invalid index/],
    [g=>g.edges[0].index=1, /off source/],
    [g=>g.edges[0].reverse='false', /invalid edge/],
    [g=>g.edges[0].to=0, /invalid edge/],
    [g=>g.loops=[[0,2,3,1]], /disconnected/],
    [g=>g.loops=[[0,1,2]], /open loop/],
    [g=>g.loops=[], /unused/],
    [g=>g.loops.push([0,1,2,3]), /reused/],
    [g=>g.edges.push(edge(1,0,0,0,true)), /duplicate span/],
    [g=>g.points[1]=point(2n*10n**100n,1,0,2n*10n**100n,3,10n**100n), /unexpected vertex/],
  ]
  for (const [mutate,expected] of mutations) {
    const g = graph()
    mutate(g)
    assert.throws(()=>checkGraph(lens,g), expected)
  }
})

test('collinear and coincident spans cannot authorize arbitrary subdivision or overlap', () => {
  const req = { operation:'union', contours:[
    [[0,0,0],[4,0,0],[2,1,0]], [[1,0,0],[5,0,0],[4,1,0]]
  ]}
  const g = {exponent:0,points:[point(0,0),point(4,0),point(2,1),point(1,0),point(5,0),point(4,1)],
    edges:[edge(0,1,0,0),edge(1,2,0,1),edge(2,0,0,2),
      edge(3,4,1,0),edge(4,5,1,1),edge(5,3,1,2)],loops:[[0,1,2],[3,4,5]]}
  assert.throws(()=>checkGraph(req,g),/overlapping spans/)
  g.points.push(point(2,0))
  assert.throws(()=>checkGraph(req,g),/unexpected vertex/)
  const fake = {exponent:0,points:[point(0,2)],edges:[],loops:[]}
  assert.throws(()=>checkGraph({operation:'union',contours:[circle(0),circle(0)]},fake),/unexpected vertex/)
})

test('equal supports with opposite traversals cannot duplicate a subarc', () => {
  const req = {operation:'union',contours:[circle(0),[[-2,0,-1],[2,0,-1]]]}
  const g = {exponent:0,points:[point(2,0),point(-2,0)],
    edges:[edge(0,1,0,0),edge(1,0,1,0)],loops:[[0,1]]}
  assert.throws(()=>checkGraph(req,g),/duplicate span/)
})

const empty = ({operation,contours}) => ({
  schema:'kjdraw.algebraic-boundary.v1', operation, exponent:0,
  sources:contours.map(rows=>Array.isArray(rows)
    ? {closed:true,vertices:rows.map(([x,y,bulge])=>({point:[x,y,0],bulge}))}
    : structuredClone(rows)),
  points:[], edges:[], loops:[], holes:[],
})

test('cell checks reject invalid input even when its intersection is empty',()=>{
  const far=[[40,40,0],[50,40,0],[50,50,0],[40,50,0]]
  const square=[[0,0,0],[1,0,0],[1,1,0],[0,1,0]]
  const ok={operation:'intersection',contours:[square,far]}
  checkCells(ok,empty(ok))
  const xor={...ok,operation:'xor'}
  assert.throws(()=>checkCells(xor,empty(xor)),/invalid operation/)
  for(const [a,why] of [
    [[[0,0,0],[2,2,0],[0,2,0],[2,0,0]],/non-simple input/],
    [[[0,0,0],[0,3,0],[2,1,0],[-2,1,0]],/non-simple input/],
    [[[0,0,0],[0,3,0],[2,1,0],[0,1,0]],/overlapping input spans|non-simple input/],
    [[[0,0,0],[1,1,0],[2,2,0]],/overlapping input spans/],
    [[[0,0,0],[2,0,0]],/overlapping input spans/],
    [[[0,0,1],[2,0,-1]],/overlapping input spans/],
    [[[0,0,0],[2,0,0],[0,0,0],[2,1,0]],/repeated input vertex/],
    [[[0,0,0],[0,0,0],[2,1,0]],/zero input chord/],
    // Arc/line tangent and secant, with a vertical line support.
    [[[0,2,1],[0,-2,0],[-2,-3,0],[-2,3,0]],/non-simple input/],
    [[[0,2,1],[0,-2,0],[-1,-3,0],[-1,3,0]],/non-simple input/],
    // Distinct circles with a vertical radical axis and two irrational roots.
    [[[0,2,-1],[0,-2,0],[2,-2,-1],[2,2,0]],/non-simple input/],
    [[[0,0,0],[1e10,0,0],[2,0,0]],/input out of range/],
    [[[0,0,2e6],[1,0,0],[2,0,0]],/input out of range/],
    [[[0,0,0],[1,0,0],[2,NaN,0]],/non-finite input/],
  ]) {
    const req={operation:'intersection',contours:[a,far]}
    assert.throws(()=>checkCells(req,empty(req)),why)
  }
})

test('a simple node sequence and correct cell winding can hide two interior pinches',()=>{
  const box=[[0,0,0],[10,0,0],[10,10,0],[0,10,0]], disk=[[5,11,1],[5,1,1]]
  const req={operation:'difference',contours:[box,disk]}
  const g=empty(req)
  g.points=[[0,0],[10,0],[10,10],[8,10],[5,1],[2,10],[0,10]].map(([x,y])=>point(x,y))
  g.edges=[[0,0],[0,1],[0,2],[1,1],[1,0],[0,2],[0,3]].map(([r,j],i)=>edge(i,(i+1)%7,r,j,r===1))
  g.loops=[[0,1,2,3,4,5,6]]
  g.holes=[false]
  // The unsplit loop visits (0,6) and (10,6) twice without listing either.
  assert.throws(()=>checkCells(req,g),/non-simple output/)
  g.points.push(point(0,6),point(10,6))
  g.edges=[edge(0,1,0,0),edge(1,8,0,1),edge(8,4,1,1,true),edge(4,7,1,0,true),edge(7,0,0,3),
    edge(8,2,0,1),edge(2,3,0,2),edge(3,8,1,1,true),edge(5,6,0,2),edge(6,7,0,3),edge(7,5,1,0,true)]
  g.loops=[[0,1,2,3,4],[5,6,7],[8,9,10]]
  g.holes=[false,false,false]
  checkCells(req,g)
})

test('separate loops may touch in the interiors of distinct semicircular edges',()=>{
  const req={operation:'union',contours:[circle(0),[[2,4,1],[-2,4,1]]]}
  const g=empty(req)
  g.points=[point(2,0),point(-2,0),point(2,4),point(-2,4)]
  g.edges=[edge(0,1,0,0),edge(1,0,0,1),edge(2,3,1,0),edge(3,2,1,1)]
  g.loops=[[0,1],[2,3]]
  g.holes=[false,false]
  checkCells(req,g)
  g.holes[1]=true
  assert.throws(()=>checkCells(req,g),/wrong hole orientation/)
})

test('two transversely crossing circles cannot be presented as independent output loops',()=>{
  const g=empty(lens)
  g.points=[point(2,0),point(-2,0),point(4,0),point(0,0)]
  g.edges=[edge(0,1,0,0),edge(1,0,0,1),edge(2,3,1,0),edge(3,2,1,1)]
  g.loops=[[0,1],[2,3]]
  g.holes=[false,false]
  assert.throws(()=>checkCells(lens,g),/crossed output loops/)
  checkCells(lens,{...empty(lens),...graph(),holes:[false]})
})

// Independent integer witness. Each pair of teeth meets in a 2x2 square.
// No SDK, serialized graph fixture or native topology helper is used.
function combSquares(n,omitCenter=false) {
  const L=3*n+2, center=i=>6*i-3*(n-1)
  const a=[[-L,-L-8,0],[L,-L-8,0],[L,-L-4,0]]
  for (let j=n-1;j>=0;j--) {
    const x=center(j)
    a.push([x+1,-L-4,0],[x+1,L,j%2?1:-1],[x-1,L,0],[x-1,-L-4,0])
  }
  a.push([-L,-L-4,0])
  const req={operation:'intersection',contours:[a,a.map(([x,y,k])=>[-y,x,k])]}
  const g=empty(req), right=i=>3+4*(n-1-i), left=i=>right(i)+2
  for (let i=0;i<n;i++) for(let j=0;j<n;j++) {
    const x=center(i), y=center(j)
    if (omitCenter && !x && !y) continue
    const t=g.points.length
    g.points.push(point(x-1,y-1),point(x+1,y-1),point(x+1,y+1),point(x-1,y+1))
    g.edges.push(edge(t,t+1,1,left(j)),edge(t+1,t+2,0,right(i)),
      edge(t+2,t+3,1,right(j)),edge(t+3,t,0,left(i)))
    g.loops.push([t,t+1,t+2,t+3])
    g.holes.push(false)
  }
  return [req,g]
}

test('complete and pruned sweeps both detect a missing interior component',()=>{
  for (const n of [7,35]) {
    const [req,g]=combSquares(n)
    assert.equal(g.points.length,4*n*n)
    assert.equal(g.loops.length,n*n)
    const {x,y}=checkCells(req,g)
    assert.ok(x>2*n && y>2*n)
    // Every remaining loop, incidence and endpoint is still correct.
    // Only a test of Boolean coverage can identify the removed square.
    assert.throws(()=>checkCells(...combSquares(n,true)),/incorrect Boolean cell/)
  }
})

test('the independent oracle enforces its own source work limit',()=>{
  assert.throws(()=>checkCells(...combSquares(40)),/source edge budget exceeded/)
})

function region(left,right=[],operation='union',a='evenodd',b='nonzero') {
  const operands=[{fillRule:a,contours:left},{fillRule:b,contours:right}]
  const graph=empty({operation,contours:[...left,...right]})
  graph.schema='kjdraw.algebraic-region.v1'
  graph.operands=operands.map(({fillRule,contours})=>({fillRule,count:contours.length}))
  return [{operation,operands},graph]
}

function squareLoop(g,i=0) {
  g.points=[point(0,0),point(4,0),point(4,4),point(0,4)]
  g.edges=[0,1,2,3].map(j=>edge(j,(j+1)%4,i,j))
  g.loops=[[0,1,2,3]]
  g.holes=[false]
}
const square=[[0,0,0],[4,0,0],[4,4,0],[0,4,0]]

test('region fill combines signed crossings, including coincident walks and empty operands',()=>{
  for (const op of ['union','intersection','difference','xor']) {
    assert.deepEqual(checkRegionCells(...region([],[],op)),{x:0,y:0})
    const [r,g]=region([], [square],op)
    if (op==='union'||op==='xor') squareLoop(g)
    checkRegionCells(r,g)
  }
  checkRegionCells(...region([square,square]))
  checkRegionCells(...region([square,square.slice().reverse()],[],'union','nonzero'))
  checkRegionCells(...region([[...square,...square]]))
  checkRegionCells(...region([square],[square],'xor'))
  const [r,g]=region([square,square],[square,square],'xor','nonzero','evenodd')
  assert.throws(()=>checkRegionCells(r,g),/incorrect Boolean cell/)
  squareLoop(g)
  checkRegionCells(r,g)
  g.operands[0].count=1
  assert.throws(()=>checkRegionCells(r,g),/operand mismatch/)
})

test('a self-intersection is a valid region node but a pinched output remains invalid',()=>{
  const bow=[[0,0,0],[4,4,0],[0,4,0],[4,0,0]]
  for (const rule of ['nonzero','evenodd']) {
    const [r,g]=region([bow],[],'difference',rule)
    g.points=bow.map(([x,y])=>point(x,y))
    g.edges=[0,1,2,3].map(i=>edge(i,(i+1)%4,0,i))
    g.loops=[[0,1,2,3]]
    g.holes=[false]
    assert.throws(()=>checkRegionCells(r,g),/non-simple output loop/)
    g.points.push(point(2,2))
    g.edges=[edge(0,3,0,3,true),edge(3,4,0,2,true),edge(4,0,0,0,true),
      edge(4,1,0,0),edge(1,2,0,1),edge(2,4,0,2)]
    g.loops=[[0,1,2],[3,4,5]]
    g.holes=[false,false]
    checkRegionCells(r,g)
    g.edges[0].reverse=false
    assert.throws(()=>checkRegionCells(r,g),/wrong direction/)
  }
})

test('region winding on curved nested boundaries and opposite repeated arcs',()=>{
  const outer=circle(0), inner=[[1,0,1],[-1,0,1]]
  checkRegionCells(...region([outer,[[2,0,-1],[-2,0,-1]]],[],'union','nonzero'))
  const [r,g]=region([outer,inner])
  g.points=[point(2,0),point(-2,0),point(1,0),point(-1,0)]
  g.edges=[edge(0,1,0,0),edge(1,0,0,1),edge(2,3,1,1,true),edge(3,2,1,0,true)]
  g.loops=[[0,1],[2,3]]
  g.holes=[false,true]
  checkRegionCells(r,g)
  g.holes[1]=false
  assert.throws(()=>checkRegionCells(r,g),/wrong hole orientation/)
  g.holes[1]=true
  g.operands[0].fillRule=r.operands[0].fillRule='nonzero'
  assert.throws(()=>checkRegionCells(r,g),/incorrect Boolean cell/)
})

test('region inputs reject undefined chords, unsupported rules and operand substitution',()=>{
  assert.doesNotThrow(()=>checkRegionCells(...region([[[0,0,0],[0,0,0]]])))
  assert.throws(()=>checkRegionCells(...region([[[0,0,1],[0,0,0]]])),/zero input chord/)
  assert.throws(()=>checkRegionCells(...region([],[],'union','positive')),/invalid fill rule/)
  assert.throws(()=>checkRegionCells(...region([],[],'offset')),/invalid operation/)
  const [r,g]=region([square],[],'intersection')
  g.sources[0].vertices[0].point[0]=3
  assert.throws(()=>checkRegionCells(r,g),/source mismatch/)
  r.operands.pop()
  assert.throws(()=>checkRegionCells(r,g),/expected two operands/)
})

function sequence(contours,raw) {
  const operands=contours.map((c,i)=>({fillRule:i%2?'nonzero':'evenodd',contours:c}))
  const steps=raw.map(([operation,left,right])=>({operation,left,right}))
  const g=empty({contours:contours.flat()})
  delete g.operation
  g.schema='kjdraw.algebraic-sequence.v1'
  g.operands=operands.map(({fillRule,contours})=>({fillRule,count:contours.length}))
  g.steps=structuredClone(steps)
  return [{operands,steps},g]
}

test('a shared subexpression is reused in a noncommutative sequence',()=>{
  const [r,g]=sequence([[square],[square,square],[],[square,square]],[
    ['intersection',0,1], // 4 is the original square
    ['difference',4,2],  // 5 is also the square
    ['union',4,5],       // 6 reuses 4
    ['xor',6,3],         // 7 is empty under nonzero
    ['difference',5,7],  // 8 is the square
  ])
  assert.throws(()=>checkSequenceCells(r,g),/incorrect Boolean cell/)
  squareLoop(g)
  checkSequenceCells(r,g)
  g.steps[1].left=2
  assert.throws(()=>checkSequenceCells(r,g),/step mismatch/)
  g.steps[1]=r.steps[1]={operation:'difference',left:2,right:4}
  assert.throws(()=>checkSequenceCells(r,g),/incorrect Boolean cell/)
})

test('one operand and a depth-1024 doubling sequence use an iterative value table',()=>{
  const steps=Array.from({length:1024},(_,i)=>['union',i,i])
  const [r,g]=sequence([[square]],steps)
  squareLoop(g)
  checkSequenceCells(r,g)
  const [q,h]=sequence([[square]],[['xor',0,0]])
  checkSequenceCells(q,h)
  g.operation='union'
  assert.throws(()=>checkSequenceCells(r,g),/operation or schema/)
})

test('operand 255 and operand 0 occupy different bits and the final step wins',()=>{
  const contours=Array.from({length:256},()=>[])
  contours[255]=[square]
  const [r,g]=sequence(contours,[['xor',255,0],['difference',256,0]])
  squareLoop(g)
  checkSequenceCells(r,g)
  r.steps[1]=g.steps[1]={operation:'intersection',left:256,right:0}
  assert.throws(()=>checkSequenceCells(r,g),/incorrect Boolean cell/)
})

test('reject invalid steps and out-of-range references even without material',()=>{
  for (const x of [-1,1,2,0.5,NaN,'0']) {
    const args=sequence([[]],[['union',0,x],['intersection',0,0]])
    assert.throws(()=>checkSequenceCells(...args),/invalid sequence step/)
  }
  assert.throws(()=>checkSequenceCells(...sequence([[]],[['offset',0,0]])),/invalid sequence step/)
  for (const n of [0,257])
    assert.throws(()=>checkSequenceCells(...sequence(Array.from({length:n},()=>[]),[['union',0,0]])),/sequence operands/)
  for (const n of [0,1025])
    assert.throws(()=>checkSequenceCells(...sequence([[]],Array.from({length:n},()=>['union',0,0]))),/sequence length/)
})

const disk=(cx,radius,clockwise=false)=>({center:[cx,0,0],radius,clockwise})

test('full circles keep both exact extrema when their binary64 images coincide',()=>{
  const cx=1e9, bits=30, radius=2**-bits
  assert.equal(cx-radius,cx+radius)
  for (const clockwise of [true,false]) {
    const c=disk(cx,radius,clockwise)
    for (const [run,[r,g]] of [
      [checkRegionCells,region([c])],
      [checkSequenceCells,sequence([[c]],[['union',0,0]])],
    ]) {
      const x=BigInt(cx)<<BigInt(bits)
      g.exponent=-bits
      g.points=[point(x-1n,0),point(x+1n,0)]
      g.edges=[edge(0,1,0,Number(clockwise),clockwise),edge(1,0,0,Number(!clockwise),clockwise)]
      g.loops=[[0,1]]
      g.holes=[false]
      run(r,g)
      const rounded=structuredClone(g)
      rounded.points[0].x=String(x)
      assert.throws(()=>run(r,rounded),/unexpected vertex/)
      const swapped=structuredClone(g)
      for (const e of swapped.edges) e.index=1-e.index
      assert.throws(()=>run(r,swapped),/wrong direction/)
      for (const e of swapped.edges) e.reverse=!e.reverse
      assert.throws(()=>run(r,swapped),/wrong hole orientation|incorrect Boolean cell/)
      g.sources[0].clockwise=!clockwise
      assert.throws(()=>run(r,g),/source mismatch/)
    }
  }
})

test('a native circle and a mixed contour share the same irrational lens witness',()=>{
  const [r,g]=region([disk(0,2)],[circle(2)],'intersection')
  Object.assign(g,graph(),{holes:[false]})
  for (const e of g.edges) if (!e.ring) e.index=1-e.index
  checkRegionCells(r,g)
  g.edges[0].index=0
  assert.throws(()=>checkRegionCells(r,g),/off source span/)
})

test('full circle metadata is exact, and input bounds do not clamp derived extrema',()=>{
  checkRegionCells(...region([disk(0,2),disk(0,2,true)],[],'union','nonzero'))
  const [r,g]=region([disk(-1e9,1e9)])
  g.points=[point(-2e9,0),point(0,0)]
  g.edges=[edge(0,1,0,0),edge(1,0,0,1)]
  g.loops=[[0,1]]
  g.holes=[false]
  checkRegionCells(r,g)
  g.sources[0].radius=1
  assert.throws(()=>checkRegionCells(r,g),/source mismatch/)
  for (const c of [disk(1e9+1,1),disk(1,-1),disk(1,0),disk(0,1e9+1),
    disk(0,1,1),disk(0,NaN),{...disk(0,1),center:[0,0,1]}])
    assert.throws(()=>checkRegionCells(...region([c])),/invalid circle/)
})

// Same exact edges, areas and cell winding. Only the traversal differs.
test('four tangencies cannot be rewired into one shell plus a touching hole',()=>{
  const box=[[-1,-1,0],[1,-1,0],[1,1,0],[-1,1,0]]
  const disk=[[-1,0,1],[1,0,1]]
  const q={operation:'difference',contours:[box,disk]}
  const base=empty(q)
  for (const [run,[req,g]] of [
    [checkCells,[q,base]],
    [checkRegionCells,region([box],[disk],'difference')],
    [checkSequenceCells,sequence([[box],[disk]],[['difference',0,1]])],
  ]) {
    g.points=[[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0]]
      .map(([x,y])=>point(x,y))
    g.edges=Array.from({length:8},(_,i)=>edge(i,(i+1)%8,0,i>>1))
    g.edges.push(edge(1,7,1,0,true),edge(3,1,1,0,true),
      edge(5,3,1,1,true),edge(7,5,1,1,true))
    g.loops=[[0,8,7],[1,2,9],[3,4,10],[5,6,11]]
    g.holes=[false,false,false,false]
    run(req,g)
    g.loops=[[0,1,2,3,4,5,6,7],[8,11,10,9]]
    g.holes=[false,true]
    assert.throws(()=>run(req,g),/distinct left faces/)
  }
})

test('an unsplit contact still separates left faces, but one pinched walk may split',()=>{
  const disk=[[-1,0,1],[1,0,1]]
  for (const size of [1,2]) {
    const box=[[-size,-1,0],[size,-1,0],[size,size,0],[-size,size,0]]
    const req={operation:'difference',contours:[box,disk]}
    const g=empty(req)
    g.points=[...box,...disk].map(([x,y])=>point(x,y))
    g.edges=[edge(0,1,0,0),edge(1,2,0,1),edge(2,3,0,2),edge(3,0,0,3),
      edge(4,5,1,1,true),edge(5,4,1,0,true)]
    g.loops=[[0,1,2,3],[4,5]]
    g.holes=[false,true]
    if (size===1) assert.throws(()=>checkCells(req,g),/distinct left faces/)
    else checkCells(req,g)
  }
})
