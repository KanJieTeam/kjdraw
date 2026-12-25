// All operands below are simple, CCW and close implicitly. Each tuple
// carries the bulge of the edge starting at the corresponding vertex.
import assert from 'node:assert/strict'

const box=(x,y,u,v)=>[[x,y,0],[u,y,0],[u,v,0],[x,v,0]]
const disk=(x,y,r)=>[[x-r,y,1],[x+r,y,1]]
const upper=(r=4)=>[[-r,0,0],[r,0,1]]
const lower=y=>[[-4,y,1],[4,y,0]]
const capsule=(x,y)=>[[x-4,y-2,0],[x+4,y-2,1],[x+4,y+2,0],[x-4,y+2,1]]
// Retain this exact binary64 construction, including its tiny x extrema.
const corner=Math.SQRT2-1
const rounded=(x,y)=>[[-4,-4,0],[4,-4,corner],[6,-2,0],[6,2,corner],
  [4,4,0],[-4,4,corner],[-6,2,0],[-6,-2,corner]].map(([u,v,k])=>[u+x,v+y,k])

// Disjoint semicircle notches occupy y=[2,3] on the top of a rectangle.
// The four vertical teeth stay two units apart. Each has a semicircular end.
const notches=[[-8,-3,0],[8,-3,0],[8,3,0]]
const teeth=[[-8,-6,0],[8,-6,0],[8,-5,0]]
for(const x of [6,2,-2,-6]) {
  notches.push([x+1,3,-1],[x-1,3,0])
  teeth.push([x+1,-5,0],[x+1,4,1],[x-1,4,0],[x-1,-5,0])
}
notches.push([-8,3,0])
teeth.push([-8,-5,0])

function * pairs(scale) {
  const d=upper()
  yield ['same-cap',d,d]
  yield ['same-round',rounded(0,0),rounded(0,0)]
  yield ['same-shift',d,[d[1],d[0]]]
  yield ['same-notch',notches,notches]
  yield ['diameter',d,lower(0)]
  yield ['partial-line',d,box(-2,-3,2,0)]
  yield ['partial-line-nested',d,box(-2,0,2,2)]
  yield ['same-arc',d,disk(0,0,4)]
  yield ['opposite-arc',d,[[-6,0,0],[-4,0,-1],[4,0,0],[6,0,0],[6,6,0],[-6,6,0]]]
  yield ['quarter-shared',d,[[0,4,0],[0,-4,1]]]
  // The chord endpoints and the bulge 1/2 give centre (0,0), radius 5
  // exactly. This shared subarc ends strictly inside the longer arc.
  yield ['subarc',upper(5),[[-4,3,0],[4,3,0.5]]]
  yield ['opposite-subarc',upper(5),[[-4,3,-0.5],[4,3,0],[4,7,0],[-4,7,0]]]
  yield ['two-pinches',d,disk(0,2,2)]
  yield ['inner-touch',d,disk(0,3,1)]
  yield ['shared-end',d,capsule(0,-2)]
  yield ['round-cross',rounded(0,0),rounded(3,2)]
  yield ['capsule-overlap',capsule(0,0),capsule(4,0)]
  yield ['four-events',d,box(-2,-3,2,5)]
  yield ['comb',notches,teeth]
  yield ['notch-subtract',notches,box(-4,-2,4,4)]
  yield ['notch-cross',notches,box(-10,2.5,10,4)]
  yield ['notch-touch',notches,box(-10,2,10,4)]
  yield ['comb-touch',teeth,box(-10,5,10,7)]
  // Physical gap stays fixed across scales. At 99 million the smallest
  // displacement is two ULPs, still distinct after the translation.
  for(const [label,gap] of [['touch',0],['gap',2**-25],['cross',-(2**-25)],
    ['near-gap',2**-20],['near-cross',-(2**-20)]]) {
    const delta=gap/scale
    yield ['arc-line-'+label,d,box(-1,4+delta,1,6+delta)]
    yield ['arc-arc-'+label,d,lower(8+delta)]
    if(gap) yield ['notch-line-'+label,notches,box(-10,2-delta,10,4)]
    if(gap) yield ['line-line-'+label,d,box(-2,-3,2,-delta)]
  }
}

// Reverse the edge order and transfer every bulge to its former target.
export function reverseRing(ring) {
  const n=ring.length
  return ring.map((_,i)=>{
    const [x,y]=ring[(n-i)%n], k=ring[n-i-1][2]
    return [x,y,k===0?0:-k]
  })
}

export function * arrangementCases() {
  for(const [frame,origin,scale] of [['unit',0,1],['world',99000000,1],['tiny',0,1/64],['large',0,1024]]) {
    const map=ring=>ring.map(([x,y,k])=>{
      const u=origin+x*scale, v=-origin+y*scale
      assert.equal(u-origin,x*scale)
      assert.equal(v+origin,y*scale)
      return [u,v,k]
    })
    for(const [family,left,right] of pairs(scale)) {
      const a=map(left), b=map(right)
      for(const operation of ['intersection','union','difference']) {
        const key=[frame,family,operation].join('-')
        const oracle={id:key,operation,contours:[a,b],tolerance:1e-7}
        for(const [order,contours] of [['ccw',[a,b]],['cw-a',[reverseRing(a),b]],
          ['cw-b',[a,reverseRing(b)]],['cw-both',[reverseRing(a),reverseRing(b)]]]) {
          const id=key+'-'+order
          yield {id,family,frame,order,scale,origin,oracle,request:{...oracle,id,contours}}
        }
      }
    }
  }
}

// Frozen follow-up to the 32 short-edge refusals observed on bef4d5710a.
// Selection is independent of the implementation being measured.
export function * tightReplayCases() {
  for(const f of arrangementCases()) {
    if(f.family!=='line-line-cross' || f.request.operation==='union') continue
    yield {...f,request:{...f.request,tolerance:1e-8},oracle:{...f.oracle,tolerance:1e-8}}
  }
}
