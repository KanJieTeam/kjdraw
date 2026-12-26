// Distance between two rational quadratic arcs on a closed parameter
// interval. A source interval uses z in [0,+infinity], with its left
// endpoint at zero. The target parameter is v in [0,+infinity].
// After clearing positive weights the squared distance minus r² is
//
//                  A(z) + B(z) v + C(z) v².
//
// Endpoints work when A<=0 or C<=0. Otherwise a target point exists
// iff B<0 and B²-4AC>=0. This also works for line and point targets.
// Each mode therefore needs at most two signs of degree <=4.
import assert from 'node:assert/strict'
import {positiveAxis} from './algebraic-audit-sweep-sign.mjs'

const neg=p=>p.map(x=>-x)
function product(p,q) {
  const out=Array(p.length+q.length-1).fill(0n)
  for (const [i,a] of p.entries()) for (const [j,b] of q.entries()) out[i+j]+=a*b
  return out
}
function mode([A,B,C],kind) {
  if (kind===0) return [neg(A)]
  if (kind===1) return [neg(C)]
  const ac=product(A,C)
  return [neg(B),product(B,B).map((x,i)=>x-4n*ac[i])]
}

// All nonzero signs are constant between consecutive odd-multiplicity
// roots. Zeros of even multiplicity can be ignored even for a strict
// inequality here: coverage extends by closedness of the target tube.
// An identically zero B cannot by itself prove an interior contact.
function sideSigns(polys,right) {
  for (const [i,p] of polys.entries()) {
    const sign=right?p.findLast(x=>x):p.find(x=>x)
    if (sign===undefined) {
      if (i===0 && polys.length===2) return false
    } else if (sign<0n) return false
  }
  return true
}

// Descartes is exact with zero or one variation (ignore zero
// coefficients). Higher counts need the full Sturm computation.
function changes(p) {
  let last=0n,count=0
  for (const x of p) {
    if (!x) continue
    if (last && (last<0n)!==(x<0n)) count++
    last=x
  }
  return count<2?count:positiveAxis(p).odd
}

// Before computing a degree-eight Sturm chain, rule out disjoint
// roots by pseudo-division of the two degree-at-most-four inputs.
// A nonconstant gcd is only a necessary condition for a common
// positive root of odd multiplicity. Keep this shortcut search-only.
function coprime(a,b) {
  const trim=p=>p.slice(0,p.findLastIndex(x=>x)+1)
  a=trim(a)
  b=trim(b)
  while (b.length>1) {
    while (a.length>=b.length) {
      const n=a.length-b.length,m=a.at(-1),k=b.at(-1)
      a=trim(a.map((v,i)=>v*k-(i<n?0n:b[i-n]*m)))
    }
    ;[a,b]=[b,a]
  }
  return b.length===1
}

// The left and right modes may hand off at a single unknown real root.
// If two polynomials each change sign once, their roots are identical
// iff the product has no odd root. No tolerance or factorization.
function handoff(left,right,search=false) {
  let pivot
  for (const p of [...left,...right]) {
    const count=changes(p)
    if (!count) continue
    if (count>1 || (pivot && ((search && coprime(pivot,p)) || changes(product(pivot,p))))) return false
    pivot=p
  }
  return true
}

function matrix(source,target,r) {
  // Lifted Bernstein controls store (X,Y,X²+Y²,W) homogeneously.
  // Absorb the two middle binomial coefficients in the power basis.
  return target.map(([u,v,s,h],i)=>source.map(([x,y,z,w],j)=>
    (z*h+s*w-2n*(x*u+y*v)-r*r*w*h)*(i===1?2n:1n)*(j===1?2n:1n)))
}

const maxDepth=4096,limit=250000
export function arcTrial(source,targets,r,triangle,split) {
  const rows=targets.map(triangle)
  const stack=[{controls:triangle(source),depth:0,cell:0n}],bands=[]
  let work=0
  while (stack.length) {
    const {controls,depth,cell}=stack.pop()
    const left=[],right=[]
    let hit=false
    for (const [index,row] of rows.entries()) {
      if (++work>limit) return {}
      const coeff=matrix(controls,row,r)
      for (let kind=0;kind<3;kind++) {
        const ps=mode(coeff,kind),entry={code:3*index+kind,ps}
        if (sideSigns(ps,false)) left.push(entry)
        if (sideSigns(ps,true)) right.push(entry)
        // At z=1 we have the actual source midpoint.
        const [a,b]=ps.map(p=>p.reduce((x,y)=>x+y))
        if (kind===2?a>0n && b>=0n:a>=0n) hit=true
      }
    }
    if (!hit) {
      const n=1n<<BigInt(depth),m=2n*cell+1n-n
      return {point:depth<53?{numerator:Number(m),denominator:Number(n)}:
        {numerator:String(m),denominator:String(n)}}
    }
    let ok=false
    pairs: for (const a of left) for (const b of right) {
      if (++work>limit) return {}
      if (handoff(a.ps,b.ps,true)) {
        bands.push([depth,a.code,b.code])
        ok=true
        break pairs
      }
    }
    if (ok) continue
    if (depth>=maxDepth) return {}
    const [l,h]=split(controls)
    stack.push({controls:h,depth:depth+1,cell:2n*cell+1n},
      {controls:l,depth:depth+1,cell:2n*cell})
  }
  return {bands}
}

// Replay from direct homogeneous samples, without control subdivision
// or a search for owners. For a quadratic f on [l,h], transforming
// t=(l+h*z)/(1+z) gives middle coefficient 4 f(mid)-f(l)-f(h).
function interpolate([a,b,c]) {
  return [a,4n*b-a-c,c]
}
function replayMode(samples,target,r,kind,direct) {
  const rows=samples.map(([x,y,z,w])=>interpolate([-1n,0n,1n].map(m=>{
    const [u,v,s,h]=direct(target,m,1n)
    return (z-r*r*w)*h+s*w-2n*x*u-2n*y*v
  })))
  return mode([0,1,2].map(j=>interpolate(rows.map(row=>row[j]))),kind)
}

export function verifyArcBands(source,targets,r,record,direct) {
  const {bands}=record
  assert.deepEqual(record,{bands})
  assert.ok(source.circle && Array.isArray(bands) && bands.length>0 &&
    bands.length<=limit,'invalid arc bands')
  const full=1n<<BigInt(maxDepth)
  let cursor=0n
  for (const band of bands) {
    assert.ok(Array.isArray(band) && band.length===3,'invalid arc band')
    const [depth,left,right]=band
    assert.ok(Number.isInteger(depth) && depth>=0 && depth<=maxDepth,'invalid arc depth')
    const n=1n<<BigInt(depth),step=full/n
    assert.ok(cursor%step===0n && cursor+step<=full,'misaligned arc band')
    const m=2n*(cursor/step)+1n-n
    const samples=[m-1n,m,m+1n].map(k=>direct(source,k,n))
    function read(code) {
      assert.ok(Number.isSafeInteger(code) && code>=0 && code<3*targets.length,'invalid arc owner')
      return replayMode(samples,targets[Math.floor(code/3)],r,code%3,direct)
    }
    const a=read(left),b=read(right)
    assert.ok(sideSigns(a,false) && sideSigns(b,true),'unproved arc boundary')
    assert.ok(handoff(a,b),'unproved arc handoff')
    cursor+=step
  }
  assert.equal(cursor,full,'incomplete arc cover')
}
