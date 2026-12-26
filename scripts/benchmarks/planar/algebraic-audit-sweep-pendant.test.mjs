import assert from 'node:assert/strict'
import {test} from 'node:test'
import {pendantShapes} from './algebraic-audit-sweep-pendant.mjs'

// Decode the stored values before subtracting endpoints. In units of
// 2^-1074 both subnormals and the largest finite double are integers.
const bits=new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x),'nonfinite scalar')
  bits.setFloat64(0,Math.abs(x))
  const word=bits.getBigUint64(0),e=word>>52n,f=word&((1n<<52n)-1n)
  const n=e?((1n<<52n)+f)<<(e-1n):f
  return x<0?-n:n
}

const sub=([x,y],[u,v])=>[x-u,y-v]
const cross=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v

// The signed weight 4pq clears the center denominator for bulge p/q.
// Rotate each weighted radius by +90 degrees to get a forward tangent.
function arc([x,y],[u,v],k,sign,id) {
  const p=ticks(k),q=1n<<1074n
  assert.ok(p*BigInt(sign)>0n,'wrong turn '+id)
  const w=4n*p*q,c=q*q-p*p
  const X=w*(x+u)/2n-c*(v-y),Y=w*(y+v)/2n+c*(u-x)
  return {start:[Y-w*y,w*x-X],end:[Y-w*v,w*u-X]}
}

function smooth(a,b,at) {
  assert.equal(cross(a,b),0n,'broken tangent '+at)
  assert.ok(dot(a,b)>0n,'reversed tangent '+at)
}

function inspect({points,bulges},[s,t]) {
  assert.ok(Array.isArray(points) && points.length===5,'vertex count')
  assert.ok(Array.isArray(bulges) && bulges.length===4,'bulge count')
  const xy=Array.from(points,p=>{
    assert.ok(Array.isArray(p) && p.length===2,'point dimension')
    return [ticks(p[0]),ticks(p[1])]
  })
  const [a,b,c,d,m]=xy
  assert.deepEqual(a,[0n,0n],'origin')
  assert.equal(new Set(xy.map(p=>p.join())).size,5,'repeated vertex')
  const six=arc(a,b,bulges[0],s,6),eight=arc(b,c,bulges[1],s,8)
  const ten=arc(c,d,bulges[2],s,10),fifty=arc(m,c,bulges[3],t,50)
  smooth([1n,0n],six.start,'A2')
  smooth(six.end,eight.start,'v11')
  smooth(eight.end,ten.start,'v17')

  // Reconstruct the two omitted straight spans. v19 is strictly
  // between v11 and v22, with no requirement to bisect the chord.
  const chord=sub(d,b)
  assert.equal(cross(chord,sub(m,b)),0n,'off chord')
  assert.ok(dot(sub(m,b),sub(d,m))>0n,'outside open chord')

  // For a positive sweep the cap is on the right of v11 -> v22.
  // Arc 50 enters it at v19 and exits through the smooth rim at v17.
  const side=BigInt(-s)
  assert.ok(side*cross(chord,sub(c,b))>0n,'apex side')
  assert.ok(side*cross(chord,eight.start)>0n,'crossing v11')
  assert.ok(side*cross(chord,ten.end)<0n,'crossing v22')
  assert.ok(side*cross(chord,fifty.start)>0n,'crossing v19')
  assert.ok(side*cross(eight.end,fifty.end)>0n,'crossing v17')

  // A circle meets a line at most twice, counting multiplicity. With
  // one transverse endpoint on the line and the other strictly on the
  // indicated side, the open arc stays on that side. This separates
  // arc 6 from the cap, and puts 50 inside triangle b,c,d. Its reverse
  // tangent at c must point inwards across both sides. Arcs 8 and 10
  // bow outside their own triangle sides and meet smoothly at c.
  assert.ok(side*cross(chord,sub(a,b))<0n,'bridge side')
  assert.ok(side*cross(sub(c,b),fifty.end)>0n,'outside triangle at 8')
  assert.ok(side*cross(sub(d,c),fifty.end)>0n,'outside triangle at 10')
}

for (const s of [-1,1]) for (const t of [-1,1]) {
  test(`mixed angle 485 pendant preserves directed turns ${s},${t}`,()=>{
    let count=0
    for (const shape of pendantShapes([s,t])) {
      count++
      try {
        inspect(shape,[s,t])
        if (count===1) {
          const {points,bulges}=shape
          const flipped=bulges.with(3,-bulges[3])
          assert.throws(()=>inspect({points,bulges:flipped},[s,t]),/wrong turn 50/)
          const moved=points.with(4,points[1])
          assert.throws(()=>inspect({points:moved,bulges},[s,t]),/repeated vertex/)
        }
      } catch (error) {
        error.message+=' (candidate '+count+')'
        throw error
      }
    }
    assert.ok(count>0,'no pendant candidate')
  })
}

// Independent control on the circle centered at (0,15625) of radius
// 25^3. Each of the three steps rotates the radius by (-7+24i)/25.
const points=[[0,0],[15000,20000],[-8400,28800],[-10296,3872],[2352,11936]]
const bulges=[1/2,1/2,1/2,1/4]
const check=(p=points,b=bulges)=>inspect({points:p,bulges:b},[1,1])

test('a one-ULP displacement hidden by rounded chord subtraction is still off the chord',()=>{
  const x=2352+2**-41
  assert.notEqual(x,2352)
  assert.equal(x-15000,2352-15000)
  assert.throws(()=>check(points.with(4,[x,11936])),/off chord/)
})

test('exact joins and one-ULP bulge errors survive extreme rescaling',()=>{
  for (const scale of [Number.MIN_VALUE,1,2**1009]) {
    const p=points.map(pair=>pair.map(v=>v*scale))
    for (const s of [-1,1]) for (const t of [-1,1]) {
      const mirror=p.map(([x,y])=>[x,s*y])
      inspect({points:mirror,bulges:[s/2,s/2,s/2,t/4]},[s,t])
    }
    for (const [i,at] of ['A2','v11','v17'].entries())
      assert.throws(()=>check(p,bulges.with(i,1/2+2**-53)),new RegExp('broken tangent '+at))
  }
})

test('collinear but reversed rays fail at the root and either smooth join',()=>{
  for (const [i,at] of ['A2','v11','v17'].entries()) {
    const p=points.map((pair,j)=>j<=i?pair:pair.map((x,k)=>2*points[i][k]-x))
    assert.throws(()=>check(p),new RegExp('reversed tangent '+at))
  }
})

test('a split beyond either endpoint, a tangent contact and a reversed crossing fail',()=>{
  const split=f=>points.with(4,[15000-25296*f,20000-16128*f])
  for (const f of [-1,2]) assert.throws(()=>check(split(f)),/outside open chord/)
  for (const f of [1/4,3/4]) check(split(f),bulges.with(3,1/8))
  // At the midpoint a semicircle has both tangents parallel to the
  // chord. Moving its start to either side reverses just one crossing.
  const half=f=>check(split(f),bulges.with(3,1))
  assert.throws(()=>half(1/2),/crossing v19/)
  assert.throws(()=>half(3/4),/crossing v19/)
  assert.throws(()=>half(1/4),/crossing v17/)
})

test('correct crossing directions alone can hide excursions through a triangle side',()=>{
  for (const t of [-1,1]) {
    const shape={points,bulges:bulges.with(3,t/2)}
    assert.throws(()=>inspect(shape,[1,t]),t>0?/outside triangle at 8$/:/outside triangle at 10$/)
  }
  // The first semicircle meets the open chord again at (672/25,196/25).
  const p=[[0,0],[0,100],[-75,0],[42,-44],[21,28]]
  assert.throws(()=>check(p,bulges.with(0,1)),/bridge side/)
})

test('missing spans, repeated vertices, nonfinite values and damaged turns fail',()=>{
  assert.throws(()=>check(points.slice(1)),/vertex count/)
  assert.throws(()=>check(points,bulges.slice(1)),/bulge count/)
  assert.throws(()=>check(points.with(0,[0,Number.MIN_VALUE])),/origin/)
  assert.throws(()=>check(points.with(4,points[1])),/repeated vertex/)
  assert.throws(()=>check(points.with(2,[NaN,1])),/nonfinite/)
  assert.throws(()=>check(points,bulges.with(3,Infinity)),/nonfinite/)
  for (const [i,id] of [6,8,10,50].entries()) for (const k of [0,-0,-bulges[i]])
    assert.throws(()=>check(points,bulges.with(i,k)),new RegExp('wrong turn '+id))
})
