// Closed-network companion to the independent graph audit. Inputs and
// results are JSON values. No projection, SDK or comparison checker.
import {isDeepStrictEqual} from 'node:util'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyDisks} from './algebraic-audit-disk-proof.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'
import {verifyOrder} from './algebraic-audit-order-proof.mjs'
import {verifyRotation} from './algebraic-audit-rotation-proof.mjs'
import {verifySections} from './algebraic-audit-section-proof.mjs'
import {verifyCorrespondence} from './algebraic-audit-correspondence-proof.mjs'
import {checkRegionLoops} from './algebraic-audit-region-loops.mjs'

function check(ok,reason) {
  if (!ok) throw new Error('region: '+reason)
}

function source(row) {
  if ('center' in row) return row
  const {start:a,end:b,bulge}=row
  for (const p of [a,b]) check(Array.isArray(p) && p.length===3 && p[2]===0,'nonplanar chord')
  return [a[0],a[1],bulge,b[0],b[1]]
}

function inputs({operation,operands},result) {
  check(['union','intersection','difference','xor'].includes(operation) &&
    result.schema==='kjdraw.algebraic-network-region.v1' &&
    result.operation===operation,'operation or schema')
  check(Array.isArray(operands) && operands.length===2 && Array.isArray(result.operands) &&
    result.operands.length===2,'operand count')
  for (const [i,{fillRule,curves}] of operands.entries()) {
    const descriptor=result.operands[i]
    check(['nonzero','evenodd'].includes(fillRule) && fillRule===descriptor.fillRule &&
      Array.isArray(curves) && curves.length===descriptor.count,'operand descriptor')
  }
  return operands.flatMap(op=>op.curves.map(source))
}

// Compute the jump from right to left along each stored edge. First
// check the boundary of each operand as a chain of original sources.
// Interior steps of a certified route telescope, so only the two ends
// contribute. Opposite residues in different operands never cancel.
function jumps(graph,split,routes) {
  const balances=graph.points.map(()=>[0,0]),delta=graph.edges.map(()=>[0,0])
  function start(h) {
    const edge=graph.edges[h>>1]
    return h&1?edge.to:edge.from
  }
  for (const {source,path} of routes) {
    const side=Number(source>=split)
    balances[start(path[0])][side]++
    balances[start(path.at(-1)^1)][side]--
    for (const h of path) delta[h>>1][side]+=h&1?-1:1
  }
  check(balances.every(([a,b])=>!a && !b),'open directed operand')
  return delta
}

// Integrate these jumps in the dual starting at infinity. Revisiting a
// face via a different edge must give the same integer pair. In particular
// a bridge has zero jump, even if it is used with high multiplicity.
function integrate(graph,delta) {
  const owner=new Int32Array(graph.edges.length*2)
  const neighbors=graph.faces.map(()=>[])
  for (const [face,{shell,holes}] of graph.faces.entries())
    for (const id of shell===null?holes:[shell,...holes])
      for (const h of graph.walks[id]) owner[h]=face
  for (const [i,[a,b]] of delta.entries()) {
    const left=owner[2*i],right=owner[2*i+1]
    neighbors[right].push([left,a,b])
    neighbors[left].push([right,-a,-b])
  }
  const stack=[0],windings=[[0,0]]
  let reached=0
  while (stack.length) {
    const face=stack.pop(),[a,b]=windings[face]
    reached++
    for (const [other,da,db] of neighbors[face]) {
      const x=a+da,y=b+db,w=windings[other]
      if (w) check(w[0]===x && w[1]===y,'inconsistent winding')
      else {
        windings[other]=[x,y]
        stack.push(other)
      }
    }
  }
  check(reached===graph.faces.length,'unreachable dual face')
  return windings
}

function select({operation,operands},windings) {
  const filled=[]
  const inside=(k,i)=>operands[i].fillRule==='nonzero'?k!==0:k%2!==0
  for (const [id,[x,y]] of windings.entries()) {
    const a=inside(x,0),b=inside(y,1)
    if (operation==='union'?a||b:operation==='intersection'?a&&b:
      operation==='difference'?a&&!b:a!==b) filled.push(id)
  }
  return filled
}

// Geometric boundary as a set, before flattening or export. Every moving
// point on it must have one incoming and one outgoing boundary half-edge.
// The correspondence proof limits its incident branches to opposite
// directions on the SAME circle. Coalescing consecutive oriented arcs
// therefore removes each moving partition without changing their union.
// Each resulting chain has fixed ends and preserved sweep, or is a whole
// circle. This zero bound need not hold for any individual atom or vertex.
function boundaryJoins(graph,vertices,boundary) {
  const links=new Map(vertices.map(({id})=>[id,{id}]))
  for (const h of boundary) {
    const edge=graph.edges[h>>1]
    const a=links.get(h&1?edge.to:edge.from),b=links.get(h&1?edge.from:edge.to)
    if (a) {
      check(a.outgoing===undefined,'multiple outgoing boundary arcs')
      a.outgoing=h
    }
    if (b) {
      check(b.incoming===undefined,'multiple incoming boundary arcs')
      b.incoming=h
    }
  }
  const joins=[]
  for (const {id,incoming,outgoing} of links.values()) {
    if (incoming===undefined && outgoing===undefined) continue
    check(incoming!==undefined && outgoing!==undefined && (incoming>>1)!==(outgoing>>1),
      'moving boundary end')
    joins.push({id,incoming,outgoing})
  }
  return joins
}

export function auditRegion(request,result,{degreeMode}={}) {
  const raw=inputs(request,result),graph=result.network
  const network=auditNetwork(raw,graph,{closed:true,degreeMode})
  verifyDisks(network.angles)
  verifyDisplacement(raw,graph,network,{degreeMode})
  verifyOrder(raw,graph,network)
  verifyRotation(raw,graph,network)
  verifySections(raw,graph,network)
  verifyCorrespondence(raw,graph,network)

  const {routes,vertices}=network.correspondence
  const delta=jumps(graph,request.operands[0].curves.length,routes)
  const windings=integrate(graph,delta),filledFaces=select(request,windings)
  check(isDeepStrictEqual(result.filledFaces,filledFaces),'incorrect face selection')
  const {boundary,orbits}=checkRegionLoops(graph,filledFaces,result.loops)
  const joins=boundaryJoins(graph,vertices,boundary)
  return {network,windings,filledFaces,boundary,orbits,joins,
    boundaryUpper:{mantissa:'0',exponent:0}}
}
