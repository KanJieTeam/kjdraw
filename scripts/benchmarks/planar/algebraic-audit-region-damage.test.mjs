import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditRegion} from './algebraic-audit-region.mjs'

const segment=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
const use=(source,reverse=false)=>({source,reverse})
const edge=(from,to,...uses)=>({from,to,uses})
const face=(shell,...holes)=>({shell,holes})
const selection=(filledFaces,...loops)=>({filledFaces,loops})
const empty=selection([]),disk=selection([1],[0,3])
const open=/open directed operand/,wrongFill=/incorrect face selection/

function graph(sources,coords,edges,walks,faces) {
  const points=coords.map(([x,y])=>({x:String(x),y:String(y),w:'1',u:'0',v:'0',r:'0'}))
  return {schema:'kjdraw.algebraic-network.v1',exponent:0,sources,points,edges,walks,faces}
}

// Changing the split leaves every source, use and walk intact. Keep the
// descriptors in sync so stale selections must fail on their own merits.
function region(network,split,operation,output,a='nonzero',b='nonzero') {
  const curves=structuredClone(network.sources)
  const operands=[{fillRule:a,curves:curves.slice(0,split)},{fillRule:b,curves:curves.slice(split)}]
  const request={operation,operands}
  const result={schema:'kjdraw.algebraic-network-region.v1',operation,network,
    operands:operands.map(({fillRule,curves})=>({fillRule,count:curves.length})),...output}
  return {request,result}
}

function accept(sample,windings) {
  const {request,result}=structuredClone(sample)
  const proof=auditRegion(request,result)
  assert.deepEqual(proof.windings,windings)
  assert.deepEqual(proof.filledFaces,sample.result.filledFaces)
  // All the controls here have simple, disjoint boundary cycles and fixed tips.
  assert.deepEqual(proof.boundary,sample.result.loops.flat().sort((a,b)=>a-b))
  assert.equal(proof.orbits,sample.result.loops.length)
  assert.deepEqual(proof.joins,[])
  assert.deepEqual(proof.boundaryUpper,{mantissa:'0',exponent:0})
  return proof.network
}

function reject(sample,reason,damage) {
  const {request,result}=structuredClone(sample)
  if (damage) damage(request,result)
  assert.throws(()=>auditRegion(request,result),reason,
    damage?String(damage):JSON.stringify([request.operation,result.operands,result.filledFaces]))
}

// Each lap contributes the lower semicircle first, then the upper.
// Both atoms are stored left to right, regardless of the source sense.
function laps(...turns) {
  const lower=[],upper=[]
  const sources=turns.flatMap((d,i)=>{
    lower.push(use(2*i,d<0))
    upper.push(use(2*i+1,d>0))
    return [segment(-d,0,d,0,d),segment(d,0,-d,0,d)]
  })
  return graph(sources,[[-1,0],[1,0]],[edge(0,1,...lower),edge(0,1,...upper)],
    [[2,1],[0,3]],[face(null,0),face(1)])
}

test('two complementary semicircles close the union but leave each operand open',()=>{
  const g=laps(1)
  accept(region(g,2,'union',disk),[[0,0],[1,0]])
  accept(region(g,0,'union',disk),[[0,0],[0,1]])
  reject(region(g,1,'union',disk),open)
  reject(region(g,1,'intersection',empty,'evenodd','evenodd'),open)
})

test('opposite laps cancel only within their operand',()=>{
  const g=laps(1,-1)
  accept(region(g,4,'union',empty),[[0,0],[0,0]])
  reject(region(g,4,'union',disk),wrongFill)
  accept(region(g,2,'intersection',disk),[[0,0],[1,-1]])
  accept(region(g,2,'xor',empty),[[0,0],[1,-1]])
  reject(region(g,2,'intersection',empty),wrongFill)
})

test('regrouping complete laps changes difference even when both operands stay closed',()=>{
  const g=laps(1,-1,1)
  accept(region(g,2,'difference',disk),[[0,0],[1,0]])
  accept(region(g,4,'difference',empty),[[0,0],[0,1]])
  reject(region(g,4,'difference',disk),wrongFill)
  reject(region(g,2,'difference',empty),wrongFill)
})

test('each fill rule acts on its own signed winding without reducing the evidence',()=>{
  const g=laps(1,1,-1,-1)
  for (const [a,b,expected,stale] of [
    ['nonzero','evenodd',disk,empty],
    ['evenodd','nonzero',empty,disk],
    ['nonzero','nonzero',empty,disk],
    ['evenodd','evenodd',empty,disk],
  ]) {
    accept(region(g,4,'difference',expected,a,b),[[0,0],[2,-2]])
    reject(region(g,4,'difference',stale,a,b),wrongFill)
  }
  const odd=laps(1,1,-1,-1,-1)
  accept(region(odd,4,'intersection',disk,'nonzero','evenodd'),[[0,0],[2,-3]])
  reject(region(odd,4,'intersection',empty,'nonzero','evenodd'),wrongFill)
})

test('nested shells inherit both windings across holes before applying parity',()=>{
  // From outside in, cross A CCW, B CW, A CCW. The innermost face is
  // numbered first and cannot be reached directly from the exterior.
  const circle=(radius,clockwise)=>({center:[0,0,0],radius,clockwise})
  const half=(source,half,reverse=false)=>({source,half,reverse})
  const g=graph([circle(3,false),circle(1,false),circle(2,true)],
    [[-3,0],[3,0],[-2,0],[2,0],[-1,0],[1,0]],[
      edge(0,1,half(0,0)),edge(0,1,half(0,1,true)),
      edge(2,3,half(2,0)),edge(2,3,half(2,1,true)),
      edge(4,5,half(1,0)),edge(4,5,half(1,1,true)),
    ],[[2,1],[0,3],[4,7],[6,5],[10,9],[8,11]],
    [face(null,0),face(5),face(3,4),face(1,2)])
  const windings=[[0,0],[2,-1],[1,-1],[1,0]]
  const annulus=selection([3],[0,3],[4,7])
  const withIsland=selection([1,3],[0,3],[4,7],[8,11])
  accept(region(g,2,'xor',annulus),windings)
  accept(region(g,2,'xor',withIsland,'evenodd'),windings)
  reject(region(g,2,'xor',annulus,'evenodd'),wrongFill)
  reject(region(g,2,'xor',withIsland),wrongFill)
})

test('a collinear bridge must be retraced even though both sides have the same face',()=>{
  // The long source goes 0 -> 2. Its return is split at 1.
  const bridge=last=>graph([segment(0,0,2,0),segment(2,0,1,0),...last],[[0,0],[1,0],[2,0]],
    [edge(0,1,use(0),...last.map(s=>use(2,s.start[0]===1))),edge(2,1,use(1),use(0,true))],
    [[0,3,2,1]],[face(null,0)])
  const g=bridge([segment(1,0,0,0)])
  const proof=accept(region(g,3,'union',empty),[[0,0]])
  assert.deepEqual(proof.correspondence.routes,[
    {source:0,path:[0,3]},{source:1,path:[2]},{source:2,path:[1]},
  ])
  reject(region(g,1,'union',empty),open)
  reject(region(bridge([]),2,'union',empty),open)
  reject(region(bridge([]),0,'union',empty),open)
  // Two uses in the same direction give even degree but nonzero residue.
  reject(region(bridge([segment(0,0,1,0)]),3,'union',empty,'evenodd'),open)
})

// A goes CCW around [0,2] x [0,1], B goes CW around [1,3] x [0,1].
// Bottom vertices 0..3 and top vertices 4..7 both run from west to east.
// A's sources are out of traversal order. Source 3 is ignored geometrically
// but still counts toward the split.
const left=[0,14,7,13],middle=[2,16,9,15],right=[4,18,11,17]
const bars=graph([
  segment(0,0,2,0),segment(2,1,0,1),segment(2,0,2,1),segment(0,1,0,1),segment(0,1,0,0),
  segment(1,0,1,1),segment(1,1,3,1),segment(3,1,3,0),segment(3,0,1,0),
],[[0,0],[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[3,1]],[
  edge(0,1,use(0)),edge(1,2,use(8,true),use(0)),edge(2,3,use(8,true)),
  edge(4,5,use(1,true)),edge(5,6,use(1,true),use(6)),edge(6,7,use(6)),
  edge(0,4,use(4,true)),edge(1,5,use(5)),edge(2,6,use(2)),edge(3,7,use(7,true)),
],[left,middle,right,[12,6,8,10,19,5,3,1]],[face(null,3),face(1),face(2),face(0)])
const outputs={
  union:selection([1,2,3],[0,2,4,18,11,9,7,13]),
  intersection:selection([1],middle),
  difference:selection([3],left),
  xor:selection([2,3],right,left),
}

test('four operations select distinct cells from the same signed winding pairs',()=>{
  for (const [operation,output] of Object.entries(outputs)) {
    accept(region(bars,5,operation,output),[[0,0],[1,-1],[0,-1],[1,0]])
    for (const stale of Object.values(outputs)) if (stale!==output)
      reject(region(bars,5,operation,stale),wrongFill)
  }
  // B minus A has a valid loop and the correct number of selected faces.
  reject(region(bars,5,'difference',selection([2],right)),wrongFill)
})

test('face selection must be a sorted exact list of bounded face ids',()=>{
  const sample=region(bars,5,'xor',outputs.xor)
  for (const ids of [[3,2],[2,2,3],[0,2,3],[2,4],[2,2.5],['2',3],[2],[]])
    reject(sample,wrongFill,(_,result)=>result.filledFaces=ids)
})

test('operation, schema and both operand descriptors bind the result to the request',()=>{
  const sample=region(bars,5,'union',outputs.union,'evenodd','nonzero')
  accept(sample,[[0,0],[1,-1],[0,-1],[1,0]])
  reject(sample,/operation or schema/,(_,r)=>r.schema='kjdraw.algebraic-network.v1')
  reject(sample,/operation or schema/,(_,r)=>r.operation='xor')
  reject(sample,/operation or schema/,(q,r)=>q.operation=r.operation='merge')
  reject(sample,/operand count/,(q)=>q.operands.pop())
  reject(sample,/operand count/,(_,r)=>r.operands.push(r.operands[0]))
  for (const i of [0,1]) {
    reject(sample,/operand descriptor/,(_,r)=>r.operands[i].count++)
    reject(sample,/operand descriptor/,(_,r)=>r.operands[i].count=String(r.operands[i].count))
    reject(sample,/operand descriptor/,(_,r)=>r.operands[i].fillRule=r.operands[1-i].fillRule)
    reject(sample,/operand descriptor/,(q,r)=>q.operands[i].fillRule=r.operands[i].fillRule='positive')
  }
})
