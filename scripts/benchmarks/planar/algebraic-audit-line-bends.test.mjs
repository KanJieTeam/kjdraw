import {test} from 'node:test'
import assert from 'node:assert/strict'
import {auditRounding,replayRounding} from './algebraic-audit-round.mjs'
import {verifyLineObstruction} from './algebraic-audit-line-obstruction.mjs'

const tick=Number.MIN_VALUE
const p=(x,y,w=1n)=>({x:String(x),y:String(y),w:String(w),r:'0',u:'0',v:'0'})
const edge=(from,to,source)=>({from,to,uses:[{source,reverse:false}]})
function cross(raw,points,exponent) {
  const sources=raw.map(([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge}))
  const graph={schema:'kjdraw.algebraic-network.v1',exponent,sources,points,
    edges:[edge(0,4,0),edge(4,1,0),edge(2,4,1),edge(4,3,1)],
    walks:[[0,5,4,2,3,6,7,1]],faces:[{shell:null,holes:[0]}]}
  const proof=auditRounding(raw,graph)
  assert.deepEqual(proof.topology,{vertices:5,edges:4,halfEdges:8,walks:1,faces:1,components:1})
  assert.deepEqual(replayRounding(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
  assert.equal(proof.tangents.lines.pairs,2)
  assert.equal(proof.tangents.lines.cuts,1)
  return proof
}

function obstruction(raw,lines,expected) {
  const {reason}=expected
  assert.equal(lines.unrepresentable,1)
  assert.deepEqual(lines.reasons,{[reason]:1})
  const {vertex,witness}=lines.examples[reason]
  assert.equal(vertex,4)
  assert.deepEqual(witness,{sources:[0,1],...expected})
  verifyLineObstruction(raw,structuredClone(witness))
  for (const damage of [
    {axis:'z'},{sources:[0,0]},{sources:[0,2]},{numerator:'-0'},
    {exponent:expected.exponent+1},{denominator:'1.0'},{reason:'other'},
    {numerator:String(2n*BigInt(expected.numerator)),exponent:expected.exponent-1},
    {numerator:String(3n*BigInt(expected.numerator)),denominator:String(3n*BigInt(expected.denominator))},
  ]) assert.throws(()=>verifyLineObstruction(raw,{...witness,...damage}))
  assert.throws(()=>verifyLineObstruction([raw[0],raw[0]],witness),/proper/)
  assert.throws(()=>verifyLineObstruction([raw[0],raw[1].with(2,1)],witness),/straight/)
}

// Each coordinate of the intersection lies exactly halfway between two
// successive binary64 inputs. Opposite low-bit parities select *different*
// ends in x and y. The second line x+y=constant passes through the new
// vertex as well. The first must acquire a right angle, attaining the
// universal line bound even at the finest possible normal binade step > 1 tick.
for (const exponent of [-1073,-1000,-52,-23]) for (const parity of [0,1])
  test('a right angle is attainable at grid '+exponent+' parity '+parity,()=>{
    const M=3n<<51n,X=M+BigInt(parity),Y=M+BigInt(1-parity),unit=2**exponent
    const a=i=>Number(X+BigInt(i))*unit,b=j=>Number(Y+BigInt(j))*unit
    const raw=[[a(0),b(0),0,a(1),b(1)],[a(-1),b(2),0,a(2),b(-1)]]
    const points=[p(X,Y),p(X+1n,Y+1n),p(X-1n,Y+2n),p(X+2n,Y-1n),
      p(2n*X+1n,2n*Y+1n,2n)]
    const proof=cross(raw,points,exponent)
    assert.deepEqual(proof.projection.points[4],[a(parity),b(1-parity)])
    const {lines,deflection}=proof.tangents
    assert.equal(lines.changed,1)
    assert.equal(lines.rightAngles,1)
    assert.deepEqual(lines.maximum,deflection.same)
    assert.deepEqual(lines.maximum.pair,[1,2])
    assert.deepEqual([lines.maximum.cross,lines.maximum.dot],['1','0'])
    obstruction(raw,lines,{axis:'x',reason:'significand',numerator:String(2n*X+1n),
      denominator:'1',exponent:exponent-1})
  })

test('the intersection at half the smallest subnormal cannot be encoded',()=>{
  const raw=[[0,-tick,0,tick,tick],[-2*tick,0,0,2*tick,0]]
  const points=[p(0,-1),p(1,1),p(-2,0),p(2,0),p(1,0,2)]
  // Put the rising line first, then the left-to-right horizontal.
  const proof=cross(raw,points,-1074)
  assert.deepEqual(proof.projection.points[4],[0,0])
  obstruction(raw,proof.tangents.lines,{axis:'x',reason:'below grid',numerator:'1',
    denominator:'1',exponent:-1075})
})

test('non-dyadic ordinate is forced even when the abscissa is representable',()=>{
  const raw=[[1,-2,0,1,2],[0,0,0,3,-1]]
  const proof=cross(raw,[p(1,-2),p(1,2),p(0,0),p(3,-1),p(3,-1,3)],0)
  obstruction(raw,proof.tangents.lines,{axis:'y',reason:'non-dyadic',
    numerator:'-1',denominator:'3',exponent:0})
  const witness=proof.tangents.lines.examples['non-dyadic'].witness
  const shifted=raw.with(1,[0,0,0,4,-1])
  assert.throws(()=>verifyLineObstruction(shifted,witness),/wrong crossing/)
  assert.throws(()=>verifyLineObstruction(shifted,{...witness,denominator:'1',exponent:-2}),/unproved/)
  // A representable true quarter keeps both supports exactly straight.
  const exact=cross(shifted,[p(1,-2),p(1,2),p(0,0),p(4,-1),p(4,-1,4)],0)
  assert.deepEqual(exact.tangents.lines,{pairs:2,changed:0,rightAngles:0,maximum:null,
    cuts:1,unrepresentable:0,reasons:{},examples:{}})
})
