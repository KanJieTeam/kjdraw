import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round.mjs'

const point=(x,y,w=1)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})
const edge=(from,to,source)=>({from,to,uses:[{source,reverse:false}]})
const face=(shell,...holes)=>({shell,holes})

// Certify the hand-written walks and owners first. Each edit starts from
// the same accepted projection and changes only the supplied numbers.
function controls(raw,vertices,edges,walks,faces,points,bulges) {
  const sources=raw.map(([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge}))
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources,
    points:vertices,edges,walks,faces}
  const original=auditNetwork(raw,graph)
  const audit=edit=>auditRoundedEmbedding(graph,{points,bulges,...edit})
  function accept(edit) {
    const result=audit(edit)
    assert.deepEqual(result.topology,original.topology)
    assert.deepEqual(result.sections.exterior,original.sections.exterior)
  }
  function reject(edit,reason) {
    assert.throws(()=>audit(edit),reason)
  }
  accept()
  return {accept,reject}
}

// Integer vertices and one oriented source per edge, already atomic.
function drawing(points,links,bulges,walks,faces) {
  const raw=links.map(([a,b],i)=>[...points[a],bulges[i],...points[b]])
  const edges=links.map(([a,b],i)=>edge(a,b,i))
  return controls(raw,points.map(([x,y])=>point(x,y)),edges,walks,faces,points,bulges)
}

function pair(points,bulges) {
  return drawing(points,[[0,1],[2,3]],bulges,[[0,1],[2,3]],[face(null,0,1)])
}

// Both pairs of lines meet at (X+1/N,0), just a quarter of the
// spacing between X and its next double. Store the numerator exactly.
const X=2**29,N=2**25
function crossing(a,b,c,d) {
  const raw=[[...a,0,...b],[...c,0,...d]]
  const vertices=[point(...a),point(BigInt(X)*BigInt(N)+1n,0,N),point(...b),point(...c),point(...d)]
  const edges=[edge(0,1,0),edge(1,2,0),edge(3,1,1),edge(1,4,1)]
  const at=t=>[a,[t,0],b,c,d]
  const sample=controls(raw,vertices,edges,[[0,6,7,2,3,5,4,1]],[face(null,0)],
    at(X+2**-23),[0,0,0,0])
  assert.equal(X+1/N,X)
  return {sample,points:at(X+1/N)}
}

test('a rational intersection rounds onto an endpoint and collapses an atom',()=>{
  const {sample,points}=crossing([X,0],[X+2,0],[X,-1],[X+1,N-1])
  sample.reject({points},/vertex collision/)
})

test('rounding a rational intersection alone swaps two rays without a new contact',()=>{
  // dx/dy on the two lines is 1/N and 1/(2N). After rounding the
  // first lower ray is vertical and the second still points left.
  // The upper rays retain their order. Only the common vertex moved.
  const {sample,points}=crossing([X,-1],[X+1,N-1],[X-1,-2*N-2],[X+1,2*N-2])
  drawing(points,[[0,1],[1,2],[3,1],[1,4]],[0,0,0,0],
    [[0,5,4,6,7,2,3,1]],[face(null,0)])
  sample.reject({points},/invalid left turn/)
})

test('unrelated endpoints can collide at signed zero without collapsing either edge',()=>{
  const at=y=>[[-2,0],[0,0],[-0,y],[0,2]]
  const sample=pair(at(1),[0,0])
  sample.accept({points:at(Number.MIN_VALUE)})
  sample.reject({points:at(-0)},/vertex collision/)
})

test('distinct vertices survive a T contact and a proper crossing one double apart',()=>{
  const at=y=>[[-2,1],[2,1],[0,3],[0,y]]
  const sample=pair(at(2),[0,0])
  sample.accept({points:at(1+Number.EPSILON)})
  sample.reject({points:at(1)},/non-vertex contact/)
  sample.reject({points:at(1-2**-53)},/non-vertex contact/)
})

test('a shared endpoint does not excuse a second line-arc intersection',()=>{
  // The lower semicircle and the segment share (-2,0). At x=-2 the
  // line is tangent there. At x=2 it cuts the arc again at (0,-2).
  const at=x=>[[-2,0],[2,0],[x,-4]]
  const sample=drawing(at(-3),[[0,1],[0,2]],[1,0],[[0,1,2,3]],[face(null,0)])
  sample.accept({points:at(-2)})
  sample.reject({points:at(2)},/non-vertex contact/)
})

test('a major arc reaches a line at its interior extremum and then crosses twice',()=>{
  // The bottom of this arc is (0,-4k), well outside the chord box.
  const sample=pair([[-4,0],[4,0],[1,-8],[-1,-8]],[1,0])
  sample.accept({bulges:[2-2**-52,0]})
  sample.reject({bulges:[2,0]},/non-vertex contact/)
  sample.reject({bulges:[2+2**-51,0]},/non-vertex contact/)
})

test('oppositely bowed arcs touch at (0,-2) before two interior crossings appear',()=>{
  const sample=pair([[-2,0],[2,0],[-2,-4],[2,-4]],[1,-.5])
  sample.accept({bulges:[1,-1+2**-53]})
  sample.reject({bulges:[1,-1]},/non-vertex contact/)
  sample.reject({bulges:[1,-1-2**-52]},/non-vertex contact/)
})

test('oppositely directed collinear intervals overlap partially or by containment',()=>{
  const at=(a,b)=>[[0,0],[6,0],[a,0],[b,0]]
  const sample=pair(at(9,8),[0,0])
  sample.accept({points:at(9,6+2**-50)})
  sample.reject({points:at(9,5)},/edge overlap/)
  sample.reject({points:at(5,2)},/edge overlap/)
})

test('distinct endpoints on the same circle allow disjoint caps but forbid shared arcs',()=>{
  // Both caps lie on x²+y²=25. Replacing the upper cap by its
  // complement covers the entire lower cap. The right cap covers part.
  const bottom=[[-4,-3],[4,-3]]
  const sample=pair([...bottom,[-4,3],[4,3]],[.5,-.5])
  sample.reject({bulges:[.5,2]},/edge overlap/)
  sample.reject({points:[...bottom,[3,4],[3,-4]]},/edge overlap/)
})

test('complementary semicircles may retrace each other or exchange shell and exterior',()=>{
  const points=[[-4,0],[4,0]],links=[[0,1],[1,0]],walks=[[0,2],[1,3]]
  const sample=drawing(points,links,[1,1],walks,[face(null,1),face(0)])
  sample.accept({bulges:[1,-.5]})
  sample.reject({bulges:[1,-1]},/edge overlap/)
  // Same disk and vertex ids, but the other walk now bounds its interior.
  drawing(points,links,[-1,-1],walks,[face(null,0),face(1)])
  sample.reject({bulges:[-1,-1]},/incorrect face ownership/)
})

test('a three-ray tree can reverse its cyclic order without any new incidence',()=>{
  const at=y=>[[0,0],[4,0],[0,y],[-4,0]]
  const links=[[0,1],[0,2],[0,3]],bulges=[0,0,0],faces=[face(null,0)]
  const sample=drawing(at(4),links,bulges,[[0,1,4,5,2,3]],faces)
  sample.accept({points:[[0,0],[4,-1],[0,4],[-4,0]]})
  drawing(at(-4),links,bulges,[[0,1,2,3,4,5]],faces)
  sample.reject({points:at(-4)},/invalid left turn/)
})

test('two tangent branches exchange curvature order with all tangent directions fixed',()=>{
  // Right semicircles of diameters d and 4 meet only at the origin.
  // Both leave along +x, and the third branch points along -x.
  const at=d=>[[0,0],[0,d],[0,4],[-3,0]]
  const links=[[0,1],[0,2],[0,3]],bulges=[1,1,0],faces=[face(null,0)]
  const sample=drawing(at(2),links,bulges,[[0,1,2,3,4,5]],faces)
  sample.accept({points:at(4-2**-51)})
  drawing(at(6),links,bulges,[[0,1,4,5,2,3]],faces)
  sample.reject({points:at(6)},/invalid left turn/)
})

test('changing only the divider bulge transfers a tree between two bounded faces',()=>{
  // The divider dips from y=-1.5 to y=-3 at x=0, passing the entire
  // detached segment. Both projections have the same outer circle.
  const points=[[-6,0],[6,0],[-1,-2],[1,-2]]
  const links=[[0,1],[1,0],[0,1],[2,3]],walks=[[0,5],[4,2],[1,3],[6,7]]
  const sample=drawing(points,links,[1,1,.25,0],walks,[face(null,2),face(0,3),face(1)])
  const bulges=[1,1,.5,0]
  drawing(points,links,bulges,walks,[face(null,2),face(0),face(1,3)])
  sample.reject({bulges},/incorrect face ownership/)
})

test('a closed component can leave its containing disk without a boundary contact',()=>{
  const at=x=>[[-5,0],[5,0],[x-1,0],[x+1,0]]
  const links=[[0,1],[1,0],[2,3],[3,2]],bulges=[1,1,1,1]
  const walks=[[0,2],[1,3],[4,6],[5,7]]
  const sample=drawing(at(0),links,bulges,walks,[face(null,1),face(0,3),face(2)])
  sample.accept({points:at(3)})
  drawing(at(7),links,bulges,walks,[face(null,1,3),face(0),face(2)])
  sample.reject({points:at(7)},/incorrect face ownership/)
})
