import assert from 'node:assert/strict'
import {test} from 'node:test'
import {verifySections} from './algebraic-audit-section-proof.mjs'

const cut=(axis,n,d,before)=>({axis,numerator:String(n),denominator:String(d),before})
const point=(x,y,w=1)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})

function source(row) {
  if (!Array.isArray(row)) return structuredClone(row)
  const [x,y,bulge,u,v]=row
  return {start:[x,y,0],end:[u,v,0],bulge}
}

// In evidence units (half a drawing unit), the two radii are 6 and 3.
// The outer bulges run CCW as stored, the inner circle CW. The vertical
// sticks at x = -1, 1 are in the disk and x = 4 is in the annulus.
function nested() {
  const raw=[[-3,0,1,3,0],[-3,0,-1,3,0],{center:[0,0,0],radius:1.5,clockwise:true},
    [-.5,-.5,0,-.5,.5],[.5,-.5,0,.5,.5],[2,-2,0,2,2]]
  const sources=raw.map(source)
  const points=[[-6,0],[6,0],[-3,0],[3,0],[-1,-1],[-1,1],[1,-1],[1,1],[4,-4],[4,4]]
    .map(([x,y])=>point(x,y,2))
  const edges=[
    {from:0,to:1,uses:[{source:0,reverse:false}]},
    {from:1,to:0,uses:[{source:1,reverse:true}]},
    {from:2,to:3,uses:[{source:2,half:0,reverse:false}]},
    {from:3,to:2,uses:[{source:2,half:1,reverse:false}]},
    {from:4,to:5,uses:[{source:3,reverse:false}]},
    {from:6,to:7,uses:[{source:4,reverse:false}]},
    {from:9,to:8,uses:[{source:5,reverse:true}]},
  ]
  const walks=[[0,2],[1,3],[4,6],[5,7],[8,9],[10,11],[12,13]]
  const faces=[{shell:null,holes:[1]},{shell:0,holes:[2,6]},{shell:3,holes:[4,5]}]
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources,points,edges,walks,faces}
  // At y = 1/2 the roots are ±sqrt(143)/2 and ±sqrt(35)/2. Both
  // crossings of each circle lie on the SAME upper edge. At x = 1/2
  // the same distances give the lower and upper hits, with no sticks.
  const sections={exterior:[1,2,4,5,6],witnesses:[
    cut('x',1,2,[1,6,5,2]),
    cut('y',1,2,[3,4,8,10,5,13,2]),
  ]}
  const evidence={gridExponent:-1,vertices:10,edges:7,uses:7,supports:5,pairs:10,
    contacts:0,tangencies:0,angles:[],sections,
    topology:{vertices:10,edges:7,halfEdges:14,walks:7,faces:3,components:5},
    displacement:{arcs:[],unionUpper:{mantissa:'0',exponent:0}}}
  return {raw,graph,evidence}
}

test('accept transverse sections away from the default cuts, including a single common witness',()=>{
  const {raw,graph,evidence}=nested()
  verifySections(raw,graph,evidence)
  // At y = -2/3 the lower arcs replace both upper arcs. All five
  // components are still crossed, so the vertical witness is redundant.
  evidence.sections.witnesses=[cut('y',-2,3,[1,6,8,10,7,13,0])]
  verifySections(raw,graph,evidence)
})

test('reject a vertex hit and a circle tangency even with all other crossings accounted for',()=>{
  const {raw,graph,evidence}=nested()
  const w=1n<<100n,cuts=evidence.sections.witnesses
  // The unchanged cut covers every component. Move the other cut down
  // by 2^-100, keeping its events. At -1 it lists both endpoint hits,
  // at +1 it omits both. Neither endpoint convention is transverse.
  for (const [height,before] of [
    [-1n,[1,6,8,10,7,13,0]],
    [1n,[3,4,5,13,2]],
    [3n,[3,13,2]],
  ]) {
    cuts[0]=cut('y',height*w+1n,w,before)
    verifySections(raw,graph,evidence)
    cuts[0]=cut('y',height,1,before)
    assert.throws(()=>verifySections(raw,graph,evidence),'y = '+height)
  }
  cuts[0]=cut('y',3n*w-1n,w,[3,4,5,13,2])
  verifySections(raw,graph,evidence)
})

test('recompute each event even when the face sequence and component coverage still agree',()=>{
  const {raw,graph,evidence}=nested()
  const cuts=evidence.sections.witnesses
  cuts[0]=cut('y',-2,3,[1,6,8,10,7,13,0])
  verifySections(raw,graph,evidence)
  for (const [label,before] of [
    ['omitted stick',[3,4,10,5,13,2]],
    ['swapped sticks',[3,4,10,8,5,13,2]],
    ['opposite direction',[3,4,9,10,5,13,2]],
    ['extra crossing',[3,4,8,8,10,5,13,2]],
    ['reused crossing',[3,4,8,8,5,13,2]],
    ['wrong semicircle',[3,6,8,10,7,13,2]],
  ]) {
    cuts[1].before=before
    assert.throws(()=>verifySections(raw,graph,evidence),label)
  }
})

test('require a witness for each component and its actual exterior walk in component order',()=>{
  const {raw,graph,evidence}=nested()
  verifySections(raw,graph,evidence)
  const {sections}=evidence
  sections.exterior=[1,2,5,4,6]
  assert.throws(()=>verifySections(raw,graph,evidence))
  sections.exterior=[1,2,4,5,6]
  sections.witnesses.pop()
  assert.throws(()=>verifySections(raw,graph,evidence))
})

test('exchanging two stick holes preserves topology and all events but changes their owners',()=>{
  const {raw,graph,evidence}=nested()
  verifySections(raw,graph,evidence)
  graph.faces[1].holes=[2,4]
  graph.faces[2].holes=[6,5]
  assert.throws(()=>verifySections(raw,graph,evidence))
})

test('a major bulge can contribute two hits beyond its chord or none on the missing cap',()=>{
  // Center (5,-3), radius 5. The CCW arc omits exactly the part above
  // y = 0. The segment exits the disk there without touching the arc.
  const raw=[[1,0,2,9,0],[4,-4,0,6,2]]
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources:raw.map(source),
    points:[point(1,0),point(9,0),point(4,-4),point(6,2)],
    edges:[{from:0,to:1,uses:[{source:0,reverse:false}]},
      {from:2,to:3,uses:[{source:1,reverse:false}]}],
    walks:[[0,1],[2,3]],faces:[{shell:null,holes:[0,1]}]}
  // Both endpoints lie left of x = 19/2. Its hits at y = -3 ± sqrt(19)/2
  // belong to edge 0, approached first from half-edge 1, then half-edge 0.
  const sections={exterior:[0,1],witnesses:[cut('x',19,2,[1,0]),cut('y',1,1,[2])]}
  const evidence={gridExponent:0,vertices:4,edges:2,uses:2,supports:2,pairs:1,
    contacts:0,tangencies:0,angles:[],sections,
    topology:{vertices:4,edges:2,halfEdges:4,walks:2,faces:1,components:2},
    displacement:{arcs:[],unionUpper:{mantissa:'0',exponent:0}}}
  verifySections(raw,graph,evidence)
  // Both components are trees. Counting the two untrimmed circle roots
  // at x = 2, 8 around the line hit x = 17/3 leaves every owner unchanged.
  sections.witnesses[1].before=[1,2,0]
  assert.throws(()=>verifySections(raw,graph,evidence))
  // At y = -1 both endpoints are above the cut. The same event list
  // now describes two hits on edge 0 at x = 5 ± sqrt(21), separated by x = 5.
  sections.witnesses[1].numerator='-1'
  verifySections(raw,graph,evidence)
})
