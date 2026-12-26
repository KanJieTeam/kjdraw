import assert from 'node:assert/strict'
import test from 'node:test'
import {roundBulge} from './algebraic-audit-round-bulge.mjs'

const point=(x,y,w=1,u=0,v=0,r=0)=>({
  x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),
})
const use=(source,reverse)=>({source,reverse})
const unit={center:[0,0,0],radius:1,clockwise:false}

// Supply just the incident source, vertices and use read by roundBulge.
function atom(row,a,b,reverse=false,exponent=0,base=0) {
  const from=Number(reverse),to=1-from
  const uses=[Array.isArray(row)?use(0,reverse):{...use(0,reverse),half:1}]
  const graph={exponent,points:[a,b],edges:[{from,to,uses}]}
  return roundBulge([row],graph,0,base)
}

test('a split major arc uses its own endpoints and the first directed use',()=>{
  // Center (0,-3), radius 5. The east cut leaves sweeps whose quarter
  // tangents are (1+sqrt(10))/3 and sqrt(10)-3, respectively.
  const raw=[[-4,0,2,4,0],[4,0,-2,-4,0],[5,-3,0,6,-3]]
  const points=[point(-4,0),point(5,-3),point(4,0),point(6,-3)]
  const edges=[
    {from:0,to:1,uses:[use(1,true),use(0,false)]},
    {from:2,to:1,uses:[use(0,true),use(1,false)]},
    {from:3,to:1,uses:[use(2,true)]},
  ]
  const g={points,edges,exponent:0}
  const read=()=>edges.map((_,i)=>roundBulge(raw,g,i,0))
  const expected=[1.387425886722793,-0.16227766016837933,0]
  assert.deepEqual(read(),expected)
  for (const edge of edges) edge.uses.reverse()
  assert.deepEqual(read(),expected)
})

test('oblique chords recover binary64 inputs across distinct graph and source grids',()=>{
  const a=point(-6,12,256),b=point(5,-4,256)
  for (const k of [Number.MIN_VALUE,2**-700,0.1,1-2**-53,1,1+2**-52,1e6]) {
    for (const value of [k,-k]) {
      const row=[-3/8,3/4,value,5/16,-1/4]
      assert.equal(atom(row,a,b,false,4,-4),value)
      assert.equal(atom(row,a,b,true,4,-4),-value)
    }
  }
  assert.equal(atom([3,-4,0.5,3,4],point(3,-4),point(3,4)),0.5)
  assert.equal(atom([3,4,2,3,-4],point(3,4),point(3,-4)),2)
})

test('clockwise angular source with independent roots at 150 and 45 degrees',()=>{
  const row={center:[3/8,-1/4,0],radius:1/2,clockwise:true,
    startAngle:150*Math.PI/180,endAngle:Math.PI/4,startAngleDegrees:150,endAngleDegrees:45}
  // cos(105 degrees) = (sqrt(2)-sqrt(6))/4. The half-angle identities
  // give tan(105 degrees / 4) = 0.49314542603130412392530089399243...
  for (const t of [1n,(1n<<1100n)+3n]) {
    const a=point(3n*t,0,32n*t,-2,0,3n*t*t),b=point(3,-2,32,2,2,2)
    assert.equal(atom(row,a,b,false,2,-3),-0.4931454260313041)
    assert.equal(atom(row,a,b,true,2,-3),0.4931454260313041)
  }
})

test('vertical diameters and antipodes with dependent radicals give exact semicircles',()=>{
  const a=point(0,0,2,1,1,2),b=point(0,0,4,-1,-1,8)
  assert.equal(atom([0,-1,1,0,1],point(0,-1),point(0,1)),1)
  assert.equal(atom([-1,-1,1,1,1],point(-1,-1),point(1,1),true),-1)
  assert.equal(atom(unit,a,b),1)
  assert.equal(atom(unit,a,b,true),-1)
  assert.equal(atom(unit,point(1,0),point(-7,0,1,2,0,9)),1)
})

test('near-coincident cuts with independent roots resolve a subnormal midpoint',()=>{
  // At height j/D the angle is asin(j/D). The sweep from 1/D to 2/D
  // gives k = 1/(4D) + O(D^-3), strictly above the leading term.
  for (const bits of [60,600,1073,1074]) {
    const d=1n<<BigInt(bits)
    const cut=j=>point(0,j,d,1,0,d*d-j*j)
    const read=reverse=>atom(unit,cut(1n),cut(2n),reverse,0,-bits)
    if (bits===1074) {
      assert.throws(()=>read(false),/underflow/)
      assert.throws(()=>read(true),/underflow/)
    } else {
      const expected=bits===1073?Number.MIN_VALUE:2**(-bits-2)
      assert.equal(read(false),expected)
      assert.equal(read(true),-expected)
    }
  }
})

// Squaring (d+i*n) twice rotates the positive x axis by 4 atan(n/d).
// The source of bulge 2 contains all of these test cuts for 0 < n/d <= 2.
function sweep(n,d,reverse=false) {
  const x=d*d-n*n,y=2n*n*d
  const end=point(25n*(x*x-y*y),50n*x*y,x*x+y*y)
  return atom([25,0,2,-7,-24],point(25,0),end,reverse)
}

test('ties choose the even word on both sides of 1 and at the normal boundary',()=>{
  const min=Number.MIN_VALUE
  for (const [odd,bits,lo,hi,even] of [
    [2n**54n-1n,54,1-2**-53,1,1],
    [2n**53n+1n,53,1,1+2**-52,1],
    [2n**53n+3n,53,1+2**-52,1+2**-51,1+2**-51],
    [2n**53n-1n,1075,2**-1022-min,2**-1022,2**-1022],
    [3n,1075,min,2*min,2*min],
    [5n,1075,2*min,3*min,2*min],
  ]) {
    const n=odd<<100n,d=1n<<BigInt(bits+100)
    assert.equal(sweep(n-1n,d),lo)
    assert.equal(sweep(n,d),even)
    assert.equal(sweep(n,d,true),-even)
    assert.equal(sweep(n+1n,d),hi)
  }
})

test('zero and infinity win their exact ties, adjacent finite results survive',()=>{
  const d=1n<<1076n
  assert.throws(()=>sweep(1n,d),/underflow/)
  assert.throws(()=>sweep(2n,d,true),/underflow/)
  assert.equal(sweep(3n,d),Number.MIN_VALUE)

  // Exercise the numerical limit on the same circle extended beyond
  // the source span. Audited source bulges are themselves bounded by 1e6.
  const boundary=(1n<<1024n)-(1n<<970n)
  assert.equal(sweep(boundary-1n,1n),Number.MAX_VALUE)
  assert.throws(()=>sweep(boundary,1n),/overflow/)
  assert.throws(()=>sweep(boundary+1n,1n,true),/overflow/)
})
