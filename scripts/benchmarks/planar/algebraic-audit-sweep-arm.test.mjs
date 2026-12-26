import assert from 'node:assert/strict'
import {test} from 'node:test'
import {openArm} from './algebraic-audit-sweep-arm.mjs'

// Lift binary64 values to units of 2^-1074 before any subtraction.
// Remove only a common power of two, preserving even a one-tick error.
function grid(values) {
  const ticks=values.map(x=>{
    assert.ok(Number.isFinite(x),'nonfinite value')
    let shift=1074n
    while (!Number.isInteger(x)) {
      x*=2
      shift--
    }
    return BigInt(x)<<shift
  })
  const mask=ticks.reduce((a,b)=>a|b,0n)
  const unit=mask & -mask
  return unit?ticks.map(x=>x/unit):ticks
}

const cross=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v
const abs=x=>x<0n?-x:x

function inspect(arm,signs,direction) {
  assert.ok(arm,'missing arm')
  const {points,bulges}=arm
  assert.ok(Array.isArray(points) && Array.isArray(bulges))
  assert.equal(points.length,signs.length+1)
  assert.equal(bulges.length,signs.length)
  const xy=grid(Array.from(points,p=>{
    assert.ok(Array.isArray(p) && p.length===2)
    return [...p]
  }).flat())
  assert.ok(xy[0]===0n && xy[1]===0n,'wrong origin')
  const axis=direction.map(BigInt)
  let previous=axis
  const ends=[]
  for (const [i,sign] of signs.entries()) {
    const j=2*i,dx=xy[j+2]-xy[j],dy=xy[j+3]-xy[j+1]
    assert.ok(dx || dy,'collapsed chord '+i)
    const [p,q]=grid([bulges[i],1])
    assert.equal(p>0n?1:p<0n?-1:0,sign,'wrong turn '+i)

    // The two tangent rays are the chord rotated by +/- 2 atan(p/q).
    const c=q*q-p*p,s=2n*p*q
    const start=[c*dx+s*dy,c*dy-s*dx],end=[c*dx-s*dy,c*dy+s*dx]
    assert.equal(cross(previous,start),0n,'misaligned tangent '+i)
    assert.ok(dot(previous,start)>0n,'reversed tangent '+i)
    ends.push({c,end})
    previous=end
  }

  // Each minor arc sweeps through < pi. Both tangent rays lie in the
  // open forward half-plane, hence so does every intermediate tangent.
  // Projection increases strictly even inside edges. Opposite arms
  // therefore occupy disjoint half-planes except at their shared root.
  for (const [i,{c,end}] of ends.entries()) {
    assert.ok(c>0n,'not a minor arc or line '+i)
    assert.ok(dot(axis,end)>0n,'lost forward projection '+i)
  }
  return xy
}

// Size and spread of the current templates, after one common dyadic
// rescaling. In the initial frame each arc is a graph with monotone
// slope. Its deviation from the axis is convex, so the endpoint cone
// contains the entire arc, including the portion between grid sites.
function checkTemplate(xy,direction) {
  const axis=direction.map(BigInt)
  for (let j=2;j<xy.length;j+=2) {
    const point=[xy[j],xy[j+1]]
    assert.ok(point.every(x=>abs(x)<2n**33n),'grid exceeds 33 magnitude bits')
    assert.ok(3n*abs(cross(axis,point))<dot(axis,point),'outside forward cone')
  }
}

for (const sign of [-1,0,1]) test('open arms in every small integer direction, turn '+sign,()=>{
  for (let n=1;n<=6;n++) for (let x=-4;x<=4;x++) for (let y=-4;y<=4;y++) {
    if (!x && !y) continue
    const signs=Array(n).fill(sign),direction=[x,y]
    try {
      const arm=openArm([...signs],[...direction])
      checkTemplate(inspect(arm,signs,direction),direction)
      if (n===1) assert.ok(Math.abs(arm.bulges[0])<=1/1024,'steep single edge')
    } catch (error) {
      error.message+=' (length '+n+', direction '+direction+')'
      throw error
    }
  }
})

test('unsupported lengths, mixed turns and invalid directions return null',()=>{
  for (const signs of [null,[],Array(7).fill(1),[2],[.5],[1,-1],[-1,0],[0,1],[1,1,1,1,1,0]])
    assert.equal(openArm(signs,[1,0]),null)
  for (const direction of [null,[],[1],[1,0,1],[0,0],[5,0],[1,-5],[.5,1],[NaN,1],[1,Infinity]])
    assert.equal(openArm([1],direction),null)
})

test('parallel but reversed tangents fail at the root and at a smooth-looking join',()=>{
  // The two chord directions are (8+i)^2 and (8+i)^6. Reflecting
  // the second chord through the join preserves collinearity there.
  const a=[63*16384,16*16384],b=[201663,186416]
  const pair=s=>({points:[[0,0],a,a.map((x,i)=>x+s*b[i])],bulges:[1/8,1/8]})
  inspect(pair(1),[1,1],[1,0])
  assert.throws(()=>inspect(pair(1),[1,1],[-1,0]),/reversed tangent 0/)
  assert.throws(()=>inspect(pair(-1),[1,1],[1,0]),/reversed tangent 1/)
})

test('a single changed bit, wrong turn or collapsed chord cannot pass',()=>{
  const line=y=>({points:[[0,0],[1,0],[2,y]],bulges:[0,0]})
  inspect(line(0),[0,0],[1,0])
  assert.throws(()=>inspect(line(Number.MIN_VALUE),[0,0],[1,0]),/misaligned tangent 1/)
  const arc=(x,k)=>({points:[[0,0],[x,16]],bulges:[k]})
  const check=arm=>inspect(arm,[1],[1,0])
  check(arc(63,1/8))
  assert.throws(()=>check(arc(63+2**-47,1/8)),/misaligned tangent 0/)
  assert.throws(()=>check(arc(63,1/8+2**-55)),/misaligned tangent 0/)
  for (const k of [-1/8,0,-0]) assert.throws(()=>check(arc(63,k)),/wrong turn/)
  assert.throws(()=>check(arc(Infinity,1/8)),/nonfinite/)
  assert.throws(()=>check(arc(63,NaN)),/nonfinite/)
  assert.throws(()=>check({points:[[0,0],[0,0]],bulges:[1/8]}),/collapsed chord/)
})

test('a major arc can point forward at both ends while running backward inside',()=>{
  const arm={points:[[0,0],[-15,8]],bulges:[4]}
  assert.throws(()=>inspect(arm,[1],[1,0]),/not a minor arc/)
})

test('a smooth sweep past one full turn with distinct vertices fails order',()=>{
  // All three arcs lie on the circle centered at (0,15625) of radius
  // 15625. The last arc passes through the origin into the first arc.
  const arm={points:[[0,0],[15000,20000],[-15000,20000],[10296,3872]],bulges:[.5,.75,.75]}
  assert.throws(()=>inspect(arm,[1,1,1],[1,0]),/lost forward projection/)
})
