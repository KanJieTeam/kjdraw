// Independent local equations for the region certificate. Prerequisites:
// verified graph, region inputs, simple left-face orbit cover and support
// correspondence. No traversal of the dual or original source routes.
import {isDeepStrictEqual} from 'node:util'

function check(ok,why) {
  if (!ok) throw new Error('region proof: '+why)
}

// Bit i describes membership for i = inside(A) + 2 * inside(B).
const masks={union:14,intersection:8,difference:2,xor:6}

export function verifyRegionSelection(request,result,proof) {
  const {network:g,loops}=result
  const {windings,network}=proof
  const {operands,operation}=request
  check(Array.isArray(windings) && windings.length===g.faces.length &&
    isDeepStrictEqual(windings[0],[0,0]),'winding exterior')
  const selected=[],left=new Int32Array(2*g.edges.length)
  for (const [id,face] of g.faces.entries()) {
    const w=windings[id]
    check(Array.isArray(w) && w.length===2 &&
      w.every(x=>Number.isSafeInteger(x) && Math.abs(x)<=network.uses),'winding range')
    let state=0
    for (const [j,x] of w.entries()) {
      const k=Math.abs(x)
      if (operands[j].fillRule==='evenodd'?k&1:k>0) state+=1<<j
    }
    if ((masks[operation]>>state)&1) selected.push(id)
    for (const walk of [face.shell,...face.holes]) {
      if (walk!==null) for (const h of g.walks[walk]) left[h]=id
    }
  }
  check(isDeepStrictEqual(proof.filledFaces,selected) &&
    isDeepStrictEqual(result.filledFaces,selected),'face selection')

  // The dual is connected for this certified planar subdivision. Fixing
  // the unbounded face and checking all jumps determines every winding.
  const cut=operands[0].curves.length,boundary=[],filled=new Set(selected)
  for (const [i,edge] of g.edges.entries()) {
    const a=left[2*i],b=left[2*i+1]
    const jump=[0,0]
    for (const use of edge.uses) jump[Number(use.source>=cut)]+=use.reverse?-1:1
    for (const j of [0,1])
      check(windings[a][j]-windings[b][j]===jump[j],'signed winding jump')
    if (filled.has(a)!==filled.has(b)) boundary.push(2*i+Number(filled.has(b)))
  }
  check(isDeepStrictEqual(proof.boundary,boundary),'oriented boundary')

  // Recover moving joins from consecutive steps of the OUTPUT loops,
  // independently of the writer's incidence scan over selected edges.
  const mobile=new Set(),joins=[],pending=new Set(boundary)
  for (const {id,evidence} of network.angles) if (!evidence.exact) mobile.add(id)
  for (const loop of loops) {
    let incoming=loop.at(-1)
    for (const outgoing of loop) {
      check(pending.delete(outgoing),'loop cover')
      const edge=g.edges[outgoing>>1],id=outgoing&1?edge.to:edge.from
      if (mobile.has(id)) joins.push({id,incoming,outgoing})
      incoming=outgoing
    }
  }
  check(!pending.size,'incomplete loop cover')
  joins.sort((a,b)=>a.id-b.id)
  check(isDeepStrictEqual(joins,proof.joins),'boundary joins')
  check(isDeepStrictEqual(proof.boundaryUpper,{mantissa:'0',exponent:0}),'boundary bound')
}
