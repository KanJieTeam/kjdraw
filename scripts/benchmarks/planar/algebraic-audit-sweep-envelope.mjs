// Independent cross-check of the added displacement from one binary64
// drawing to another. No topology assumptions, floating point sampling,
// trigonometry or calls to the recovery estimator. A rejection identifies
// a dyadic parameter where the *paired* displacement exceeds the claim.
// It says nothing about a closest-point or reparametrized distance.
import assert from 'node:assert/strict'

const bytes=new DataView(new ArrayBuffer(8))
function unpack(x) {
  assert.ok(Number.isFinite(x),'finite coordinate or bulge required')
  if (!x) return [0n,0]
  bytes.setFloat64(0,x)
  const bits=bytes.getBigUint64(0),e=Number(bits>>52n&2047n)
  const m=(bits&((1n<<52n)-1n))+(e?1n<<52n:0n)
  return [x<0?-m:m,e?e-1075:-1074]
}
const subtract=(a,b)=>a.map((x,i)=>x-b[i])
function product(a,b) {
  const c=Array(a.length+b.length-1).fill(0n)
  for (let i=0;i<a.length;i++) for (let j=0;j<b.length;j++) c[i+j]+=a[i]*b[j]
  return c
}

// In homogeneous variables v=1-u,w=u store coefficients of v^(n-i)w^i,
// including the binomial factors. The rational quadratic from A to B
// with bulge p/q has denominator q²(v+w)²+p²(v-w)² > 0. Its middle
// coefficient shifts the midpoint to (A+B)/2 - k left(B-A)/2.
// In the frame of B-A, deviations from the chord midpoint equal
// ((1+k²)t, -k(1-t²))/(2(1+k²t²)), t=2u-1. Thus it follows the arc
// continuously with argument change 4 atan(k), also for major arcs.
function quadratic([x,y,X,Y],[n,e]) {
  const p=n<<BigInt(Math.max(0,e)),q=1n<<BigInt(Math.max(0,-e))
  const a=q*q+p*p,b=q*q-p*p,c=2n*p*q
  return [[a*x,b*(x+X)+c*(Y-y),a*X],[a*y,b*(y+Y)-c*(X-x),a*Y],[a,2n*b,a]]
}

// The squared inequality after clearing the two positive denominators
// is homogeneous of degree eight. Use one exact coordinate grid per edge.
export function driftPolynomial({from,to},i,before,after,bound) {
  const images=[before,after]
  const pairs=images.map(image=>[from,to].flatMap(id=>{
    const point=image.points[id]
    assert.ok(Array.isArray(point) && point.length===2,'invalid point')
    return point.map(unpack)
  }))
  const exponent=Math.min(bound[1],...pairs.flat().map(t=>t[1]))
  const lift=([m,e])=>m<<BigInt(e-exponent)
  const [a,b]=images.map((image,j)=>quadratic(pairs[j].map(lift),unpack(image.bulges[i])))
  const square=x=>product(x,x)
  let margin=square(product(a[2],b[2]).map(t=>t*lift(bound)))
  for (let d=0;d<2;d++)
    margin=subtract(margin,square(subtract(product(a[d],b[2]),product(b[d],a[2]))))
  return margin
}

const choose=[[1n]]
for (let j=1;j<=8;j++) {
  const prev=choose[j-1]
  choose.push(Array.from({length:j+1},(_,i)=>(prev[i-1]??0n)+(prev[i]??0n)))
}
// Restrict to the left half by (v,w) -> (2v+w,w). A common factor
// of 2^8 has no effect on signs. Reverse twice for the right half.
function half(poly) {
  return poly.map((_,j)=>{
    let sum=0n
    for (let i=0;i<=j;i++) sum+=poly[i]*choose[8-i][j-i]
    return sum<<BigInt(8-j)
  })
}

export function checkSweepDrift(graph,before,after,extra,maxDepth=10) {
  const {mantissa,exponent}=extra
  assert.ok(typeof mantissa==='string' && /^(0|[1-9][0-9]*)$/.test(mantissa) &&
    Number.isSafeInteger(exponent) && Math.abs(exponent)<=4096,'invalid dyadic bound')
  assert.ok(Number.isInteger(maxDepth) && maxDepth>=0 && maxDepth<=16,'invalid split limit')
  for (const image of [before,after]) {
    assert.equal(image.points.length,graph.points.length)
    assert.equal(image.bulges.length,graph.edges.length)
  }
  const bound=[BigInt(mantissa),exponent]
  const report={status:'certified',edges:graph.edges.length,leaves:0,depth:0}
  function inspect(poly,edge,index,depth) {
    report.depth=Math.max(report.depth,depth)
    // Nonnegative coefficients suffice on the entire closed subinterval.
    if (poly.every(t=>t>=0n)) { report.leaves++; return }
    if (poly[0]<0n || poly[8]<0n) {
      report.status='violated'
      report.witness={edge,numerator:index+Number(poly[0]>=0n),denominator:2**depth}
      return
    }
    if (depth===maxDepth) {
      report.status='unresolved'
      report.leaves++
      return
    }
    inspect(half(poly),edge,2*index,depth+1)
    if (report.status!=='violated')
      inspect(half(poly.toReversed()).reverse(),edge,2*index+1,depth+1)
  }
  for (const [i,edge] of graph.edges.entries()) {
    inspect(driftPolynomial(edge,i,before,after,bound),i,0,0)
    if (report.status==='violated') break
  }
  return report
}
