import assert from 'node:assert/strict'
import {test} from 'node:test'
import {cycleObstruction} from './algebraic-audit-repair-cycle.mjs'
import {verifyCycleObstruction} from './algebraic-audit-repair-cycle-proof.mjs'

const ray=(x,y,turn)=>({x,y,turn})
const proof=steps=>({kind:'cycle rotation',steps})
const reverse=steps=>steps.slice().reverse().map(i=>-i)

// Exercise replay with independently chosen walks as well as the search
// result. Neither the starting arc nor the traversal order is canonical.
function check(directions,links,walk) {
  const original=structuredClone({directions,links})
  const found=cycleObstruction(directions,links)
  if (walk) {
    assert.equal(found?.kind,'cycle rotation')
    assert.ok(found.steps.length>0 && found.steps.length<=2*links.length)
    for (const record of [JSON.parse(JSON.stringify(found)),proof(walk),proof(reverse(walk))])
      assert.equal(verifyCycleObstruction(directions,links,record),true)
  } else assert.equal(found,null)
  assert.deepEqual({directions,links},original)
  return found
}

const links=[[1,2],[0,7],[3,4],[6,5]]
const loop=[1,3,-4,-2]

// With p=x+iy and q=u+iv the four successive multipliers are
// -p/q, q/p, -p/q, q/p. Each step inverts the previous rotation,
// so the walk multiplies the starting ray by (q/p)^4.
function four(x,y,u,v) {
  return [
    ray(x,y,1),ray(-x,-y,-1),ray(u,v,1),ray(u,v,-1),
    ray(x,y,1),ray(x,y,-1),ray(-u,-v,1),ray(u,v,-1),
  ]
}

test('the projected vertical seams break the four-arc cycle on either side of a square',()=>{
  // vertical-1.0000000037252903 has a=2^28, b=a+1. At b=a all
  // four bulges sqrt(2)-1 work. Even changes invisible to binary64
  // move q/p off the imaginary axis while keeping it nonreal.
  for (const a of [1n<<28n,1n<<540n]) {
    const square=four(a,-a,-a,-a)
    check(square,links)
    for (const b of [a-1n,a+1n]) {
      const directions=four(a,-b,-a,-b)
      const found=check(directions,links,loop)
      assert.throws(()=>verifyCycleObstruction(square,links,found))
      check(directions,links.slice(0,3))
    }
  }
})

test('storage reversals, link reversals, reflection and independent positive scales preserve the result',()=>{
  for (let mask=0;mask<16;mask++) {
    const flip=h=>h^((mask>>(h>>1))&1)
    const backwards=i=>mask&(8>>i)
    const pairs=links.map(([h,j],i)=>backwards(i)?[flip(j),flip(h)]:[flip(h),flip(j)])
    const steps=loop.map(i=>backwards(Math.abs(i)-1)?-i:i)
    for (const b of [3n,4n]) {
      const directions=four(3n,-b,-3n,-b).map((_,h,source)=>{
        const {x,y,turn}=source[flip(h)],scale=(1n<<BigInt(30*h))+3n
        return ray(scale*(3n*x-4n*y),-scale*(4n*x+3n*y),-turn)
      })
      check(directions,pairs,b===3n?null:steps)
    }
  }
})

test('a half turn is an obstruction even though the final ray is parallel',()=>{
  // (-1-i)^4 = -4. Two laps give +16, hence no obstruction.
  const directions=four(1n,0n,-1n,-1n)
  check(directions,links,loop)
  assert.throws(()=>verifyCycleObstruction(directions,links,proof([...loop,...loop])))
  const padded=[1,-1,1,-1,...loop]
  assert.equal(verifyCycleObstruction(directions,links,proof(padded)),true)
  assert.throws(()=>verifyCycleObstruction(directions,links,proof([...loop,...loop,...loop])))
})

test('an odd circuit can move the test ray while fixing a feasible rotation',()=>{
  // The circle through (25,0), (-7,24), (-7,-24) has bulges 1/2,3/4,1/2.
  // The aligned join rays are (24,7), (0,1), (-24,7) in link order.
  // One lap fixes (3-4i)/5 but sends 1 to (-7-24i)/25.
  const directions=[
    ray(-4n,3n,1),ray(4n,-3n,-1),ray(0n,1n,1),
    ray(0n,1n,-1),ray(-4n,-3n,1),ray(4n,3n,-1),
  ]
  const pairs=[[1,2],[0,5],[3,4]],lap=[1,3,-2]
  check(directions,pairs)
  for (const walk of [lap,reverse(lap),[...lap,...lap]])
    assert.throws(()=>verifyCycleObstruction(directions,pairs,proof(walk)))
})

// Two triangles meet opposite ends of a two-arc path. Each triangle
// uses two spokes at the same half-edge. Its four-link walk has three
// exponent changes and is a reflection, despite the even step count.
const joined=[[1,2],[0,4],[0,9],[5,6],[7,8],[3,10],[3,15],[11,12],[13,14]]
const left=[2,4,5,-3],right=[6,8,9,-7]
const both=[...left,1,...right,-1]

function triangles(x,y) {
  const arc=(x,y,turn=1)=>[ray(x,y,turn),ray(-x,-y,-turn)]
  const east=()=>arc(1n,0n),west=()=>arc(-1n,0n,-1)
  return [...arc(4n,3n),...arc(x,y),...west(),...west(),...east(),...east(),...east(),...west()]
}

test('two incompatible odd cycles need a walk across the connecting link in both directions',()=>{
  // Each triangle forces a vertical tangent line at its attachment.
  // Thus the two tangent lines at the middle must have directions
  // -i(4+3i)^2 and -i(x+iy)^2. For (3,4) they are distinct.
  const directions=triangles(3n,4n)
  const found=check(directions,joined,both)
  assert.ok(found.steps.includes(1) && found.steps.includes(-1))
  for (const walk of [left,right,[...left,...left],[...right,...right]])
    assert.throws(()=>verifyCycleObstruction(directions,joined,proof(walk)))
  // Cut either triangle. A single reflection has a fixed axis.
  for (const cut of [4,8]) check(directions,joined.filter((_,i)=>i!==cut))
})

test('compatible odd cycles admit exact bulges, including a major arc and negative semicircles',()=>{
  const directions=triangles(4n,3n)
  // Bulges 2 and 1/2 on the path and signed units on the triangles
  // give (24,-7) at the middle and (0,-1) at every other contact.
  check(directions,joined)
  assert.throws(()=>verifyCycleObstruction(directions,joined,proof(both)))
})

test('replay rejects malformed records, invalid link numbers and broken walks',()=>{
  const directions=four(3n,-4n,-3n,-4n)
  const valid=proof(loop)
  const reject=record=>assert.throws(()=>verifyCycleObstruction(directions,links,record))
  assert.equal(verifyCycleObstruction(directions,links,valid),true)
  for (const bad of [null,{},[],{steps:loop},{...valid,kind:'cycle conflict'},{...valid,extra:0},
    proof(null),proof('1342'),proof([]),proof({...loop}),proof(new Array(4))]) reject(bad)
  for (const step of [0,-0,5,-5,1.5,NaN,Infinity,'1',1n,true,null,2**32+1])
    reject(proof([step,...loop.slice(1)]))
  for (const steps of [
    [1,3,-4],          // open
    [1,-4,3,-2],       // ends at the start but jumps between arcs
    [1,3,4,-2],        // lost reversal
    [1,-1],            // closed identity
    [...loop,...reverse(loop)],
  ]) reject(proof(steps))
})
