import assert from 'node:assert/strict'
import {test} from 'node:test'
import {cornerShapes} from './algebraic-audit-sweep-corner.mjs'

// Recover the circle center from the actual binary64 bulge p/q.
// W is signed, so rotating W times each radius by +90 degrees gives
// the forward tangent for both clockwise and counterclockwise arcs.
function tangents([x,y],[u,v],k) {
  if (!k) return [[u-x,v-y],[u-x,v-y]]
  let q=1n
  while (!Number.isInteger(k)) {
    k*=2
    q*=2n
  }
  const p=BigInt(k),w=4n*p*q,c=q*q-p*p
  const cx=w*(x+u)/2n-c*(v-y),cy=w*(y+v)/2n+c*(u-x)
  return [[cy-w*y,w*x-cx],[cy-w*v,w*u-cx]]
}

function inspect({points,bulges},signs,cut) {
  const n=signs.length
  assert.ok(Array.isArray(points) && points.length===n+1,'vertex count')
  assert.ok(Array.isArray(bulges) && bulges.length===n,'bulge count')
  const xy=Array.from(points,point=>{
    assert.ok(Array.isArray(point) && point.length===2 &&
      Number.isInteger(point[0]) && Number.isInteger(point[1]),'integer vertex')
    return point.map(BigInt)
  })
  assert.deepEqual(xy[0],[0n,0n],'origin')
  assert.ok(xy[n][0]>0n && xy[n][1]===0n,'positive horizontal span')
  assert.equal(new Set(xy.map(p=>p.join())).size,n+1,'repeated vertex')

  let previous
  for (const [i,sign] of signs.entries()) {
    const k=bulges[i]
    assert.ok(Number.isFinite(k),'nonfinite bulge '+i)
    assert.equal(k>0?1:k<0?-1:0,sign,'wrong turn '+i)
    const [start,end]=tangents(xy[i],xy[i+1],k)
    if (i) {
      const [a,b]=previous,[u,v]=start
      const cross=a*v-b*u
      if (i===cut) assert.notEqual(cross,0n,'parallel corner '+i)
      else {
        assert.equal(cross,0n,'broken tangency '+i)
        assert.ok(a*u+b*v>0n,'reversed tangent '+i)
      }
    }
    previous=end
  }
}

const turns=[1,0,-1]
for (const left of [1,2,3]) for (const right of [1,2,3]) {
  test(`corner ${left}+${right} preserves all pairs of constant turn signs`,()=>{
    for (const inside of [true,false]) for (const a of turns) for (const b of turns) {
      const signs=Array(left).fill(a).concat(Array(right).fill(b))
      let count=0
      try {
        for (const shape of cornerShapes([...signs],inside,left)) {
          count++
          inspect(shape,signs,left)
        }
        assert.ok(count>0,'no corner candidate')
      } catch (error) {
        error.message+=` (signs=[${signs}], inside=${inside}, candidate=${count})`
        throw error
      }
    }
  })
}

test('equal arc signs cannot hide a forged cut between 1+3 and 3+1',()=>{
  const signs=[1,1,1,1]
  for (const cut of [1,3]) for (const inside of [true,false]) {
    const {value:shape}=cornerShapes([...signs],inside,cut).next()
    inspect(shape,signs,cut)
    assert.throws(()=>inspect(shape,signs,4-cut),cut===1?/broken tangency 1/:/parallel corner 1/)
  }
})

test('a semicircle hides a smooth corner and collinear lines can double back',()=>{
  const points=[[0,0],[3,-6],[7,-4],[15,0]]
  const check=(p,k)=>inspect({points:p,bulges:[k,0,0]},[1,0,0],1)
  check(points,1/2)
  // The two chords are perpendicular, yet the arc exits along (6,3).
  assert.throws(()=>check(points,1),/parallel corner 1/)
  assert.throws(()=>check(points.with(2,[17,1]),1/2),/reversed tangent 2/)
  assert.throws(()=>check(points.with(2,[7,-3]),1/2),/broken tangency 2/)
})

test('antiparallel corner rays fail but a one-ULP departure is transverse',()=>{
  const check=k=>inspect({points:[[0,0],[1,2],[2,0]],bulges:[k,0]},[1,0],1)
  // For k=1/2 the arriving ray (-5,10) opposes the line (1,-2).
  assert.throws(()=>check(1/2),/parallel corner 1/)
  check(1/2+2**-53)
  check(1/2-2**-54)
})

test('one ULP in an arc breaks a smooth join on either side of the cut',()=>{
  // At the two smooth joins the forward rays are (-7,24) and (-7,-24).
  const points=[[0,0],[3,4],[-3,4],[3,-4],[3,0]]
  const check=(k,reverse)=>{
    const bulges=[1/2,k,1/2,0]
    if (!reverse) return inspect({points,bulges},[1,1,1,0],3)
    const back=points.toReversed().map(([x,y])=>[3-x,-y])
    inspect({points:back,bulges:bulges.toReversed().map(b=>-b)},[0,-1,-1,-1],1)
  }
  for (const reverse of [false,true]) {
    check(3/4,reverse)
    assert.throws(()=>check(3/4+2**-53,reverse),reverse?/broken tangency 2/:/broken tangency 1/)
  }
})

test('a unit determinant between two lines survives cancellation',()=>{
  const m=2**51
  // The last two chords are (m,m-1) and (m+1,m). Their floating
  // products coincide even though the exact determinant is one.
  assert.equal(m*m,(m-1)*(m+1))
  const points=[[0,0],[1,1-2*m],[m+1,-m],[2*m+2,0]]
  assert.throws(()=>inspect({points,bulges:[1/2,0,0]},[1,0,0],1),/broken tangency 2/)
})

test('malformed spans, repeated vertices and forged turns fail independently',()=>{
  const points=[[0,0],[3,-6],[7,-4],[15,0]],bulges=[1/2,0,0]
  const check=(p,b)=>inspect({points:p,bulges:b},[1,0,0],1)
  check(points,bulges)
  assert.throws(()=>check(points.slice(1),bulges),/vertex count/)
  assert.throws(()=>check(points,bulges.slice(1)),/bulge count/)
  assert.throws(()=>check(points.with(0,[1,0]),bulges),/origin/)
  for (const end of [[0,0],[-15,0],[15,1]])
    assert.throws(()=>check(points.with(3,end),bulges),/positive horizontal span/)
  for (const p of [[7.5,-4],[Infinity,-4]])
    assert.throws(()=>check(points.with(2,p),bulges),/integer vertex/)
  for (const p of [points[0],points[1],points[3]])
    assert.throws(()=>check(points.with(2,p),bulges),/repeated vertex/)
  for (const k of [NaN,Infinity,-Infinity])
    assert.throws(()=>check(points,bulges.with(0,k)),/nonfinite bulge 0/)
  for (const k of [-1/2,0,-0])
    assert.throws(()=>check(points,bulges.with(0,k)),/wrong turn 0/)
  assert.throws(()=>check(points,bulges.with(1,Number.MIN_VALUE)),/wrong turn 1/)
})
