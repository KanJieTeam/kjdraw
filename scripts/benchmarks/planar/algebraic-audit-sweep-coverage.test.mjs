// Independent rational examples on the circle x^2 + y^2 = 625^2.
// A half-angle with tan(theta/4)=1/2 rotates (625,0) to (-175,600).
// The turn for 3/4 reaches (-527,336). Either ordering of the two turns
// reaches (-175,-600), since (1/2+3/4)/(1-3/8)=2.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {coverUpper} from './algebraic-audit-sweep-coverage.mjs'
import {verifySeparation} from './algebraic-audit-sweep-hausdorff.mjs'

const A=[625,0],B=[-175,600],C=[-175,-600],D=[-527,336]
const first={points:[A,B,C],bulges:[0.5,0.75]}
const second={points:[A,D,C],bulges:[0.75,0.5]}
const edge=(from,to)=>({from,to})
const path={edges:[edge(0,1),edge(1,2)]}
const zero={mantissa:'0',exponent:0}
const radius=(m,e)=>({mantissa:String(m),exponent:e})
const upper=(graph,a,b)=>coverUpper(graph,a,b)?.upper

function variant(image,quarter,reflected,shift,e) {
  const points=image.points.map(([x,y])=>{
    if (reflected) y=-y
    x+=shift
    for (let i=0;i<quarter;i++) [x,y]=[-y,x]
    return [x*2**e,y*2**e]
  })
  return {points,bulges:image.bulges.map(k=>reflected?-k:k)}
}

test('reordered major-arc partition covers the same sectors across the angular seam',()=>{
  for (const e of [-1074,-900,-26,0,62,1000]) for (let q=0;q<4;q++)
    for (const mirror of [true,false]) {
      const a=variant(first,q,mirror,0,e),b=variant(second,q,mirror,3,e)
      const c=variant(second,q,mirror,0,e)
      assert.deepEqual(upper(path,a,c),zero)
      assert.deepEqual(upper(path,a,b),radius(3,e))
      // The translated extreme A realizes this upper bound exactly.
      const witness={side:1,edge:0,numerator:-1,denominator:1}
      verifySeparation(path,a,b,witness,radius(3,e))
      assert.throws(()=>verifySeparation(path,a,b,witness,radius(7,e-1)),/unproved separation/)
      // Same support, same two endpoints, complementary final arc.
      b.bulges[1]=-1/b.bulges[1]
      assert.equal(coverUpper(path,a,b),null)
    }
})

test('coverage counts overlapping intervals once, including reverse duplicates',()=>{
  const graph={edges:[...path.edges,edge(2,0),edge(1,0)]}
  const image={points:first.points,bulges:[0.5,0.75,-2,-0.5]}
  const other={points:second.points,bulges:[0.75,0.5,-2,-0.75]}
  assert.deepEqual(upper(graph,image,other),zero)
  // The 2 bulge alone spans the whole proper trace. Add a copy in
  // reverse and move a duplicate to another already covered interval.
  const repeated={edges:[edge(0,2),edge(2,0),edge(0,1)]}
  const left={points:first.points,bulges:[2,-2,0.5]}
  const right={points:second.points,bulges:[2,-2,0.75]}
  assert.deepEqual(upper(repeated,left,right),zero)
  const gap={...right,bulges:[-0.5,0.5,0.75]}
  assert.equal(coverUpper(repeated,left,gap),null)
  const wrong=structuredClone(other)
  wrong.points[1][0]+=2**-43
  assert.equal(coverUpper(graph,image,wrong),null)
  const missing={...other,bulges:[0.75,0,-2,-0.75]}
  assert.equal(coverUpper(graph,image,missing),null)
})

test('connected line cuts can slide, but a gap on the same support cannot disappear',()=>{
  const a={points:[[0,0],[1,0],[8,0]],bulges:[0,0]}
  const b={points:[[8,0],[6,0],[0,0]],bulges:[0,0]}
  assert.deepEqual(upper(path,a,b),zero)
  assert.deepEqual(upper(path,a,{...a,points:[[0,0],[12,0],[8,0]]}),radius(1,2))
  const two={edges:[edge(0,1),edge(2,3)]}
  const left={points:[[0,0],[1,0],[7,0],[8,0]],bulges:[0,0]}
  const right={points:[[0,0],[4,0],[7,0],[8,0]],bulges:[0,0]}
  const cover=coverUpper(two,left,right)
  assert.deepEqual(cover,{circles:0,segments:2,upper:radius(3,0)})
  verifySeparation(two,left,right,{side:1,edge:0,numerator:1,denominator:1},cover.upper)
  assert.equal(coverUpper(path,a,{...b,points:[[0,0],[0,0],[8,0]]}),null)
})

test('nonparallel segments use endpoint interpolation with outward rounding',()=>{
  const a={points:[[0,0],[1,0],[2,0]],bulges:[0,0]}
  const b={points:[[0,0],[1.5,0.5],[3,1]],bulges:[0,0]}
  const d=upper(path,a,b)
  const n=BigInt(d.mantissa)<<BigInt(1074+d.exponent)
  const square=2n<<2148n
  assert.ok((n-1n)**2n<square && n*n>square)
  assert.deepEqual(upper(path,b,a),d)
})
