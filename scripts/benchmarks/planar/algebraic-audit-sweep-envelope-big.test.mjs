import assert from 'node:assert/strict'
import {test} from 'node:test'
import {checkSweepDrift} from './algebraic-audit-sweep-envelope.mjs'

const graph={points:[0,1],edges:[{from:0,to:1}]}
const arc=(a,b,k)=>({points:[a,b],bulges:[k]})
const centered=(x,y,k)=>arc([-x,-y],[x,y],k)
const bound=(n,exponent)=>({mantissa:String(n),exponent})
const min=Number.MIN_VALUE,max=Number.MAX_VALUE,word=(1n<<53n)-1n

// Each construction supplies the exact maximum n * 2^e and a parameter
// attaining it. The strict test removes a bit too small for binary64.
// For a constant distance or two equal endpoint maxima either tip works.
function tight(a,b,n,e,numerator=1,denominator=2) {
  const depth=Math.max(1,Math.log2(denominator))
  const exact=checkSweepDrift(graph,a,b,bound(n,e),depth)
  assert.equal(exact.status,'certified')
  assert.equal(exact.witness,undefined)
  const below=checkSweepDrift(graph,a,b,bound((n<<64n)-1n,e-64),depth)
  assert.equal(below.status,'violated')
  const w=below.witness
  assert.equal(w.edge,0)
  assert.equal(w.denominator,denominator)
  if (denominator===1) assert.ok(w.numerator===0 || w.numerator===1)
  else assert.equal(w.numerator,numerator)
}

test('fixed chord preserves sagitta differences across the binary64 exponent range',()=>{
  // At t=2u-1 the gap for half-chord h and bulges b,c is
  // h |b-c| (1-t²) / sqrt((1+b²t²)(1+c²t²)). Equality is at u=1/2.
  for (const sign of [-1,1]) {
    const tiny=k=>arc([0,0],[0,min],sign*k)
    tight(tiny(0),tiny(min),1n,-2149)
    tight(tiny(2**-1022-min),tiny(2**-1022),1n,-2149)
    tight(tiny(0),tiny(max),word,-104)
    const huge=k=>centered(max,0,sign*k)
    tight(huge(0),huge(min),word,-103)
    tight(huge(max-2**971),huge(max),word,1942)
    tight(huge(-max),huge(max),word*word,1943)
  }
})

test('a subnormal translation adds one exact tick to an overflowing major sagitta',()=>{
  const line=centered(max,0,0)
  for (const sign of [-1,1]) {
    // The translation and the maximum bow point in the same direction.
    // MAX_VALUE² = word² * 2^1942, MIN_VALUE = 2^-1074.
    const moved=arc([-max,-sign*min],[max,-sign*min],sign*max)
    tight(line,moved,((word*word)<<3016n)+1n,-1074)
    const short=checkSweepDrift(graph,line,moved,bound(word*word,1942))
    assert.equal(short.status,'violated')
    assert.deepEqual(short.witness,{edge:0,numerator:1,denominator:2})
    tight(centered(max,0,sign*max),moved,1n,-1074,0,1)
  }
})

test('rigid translations have constant Euclidean drift even on near-full turns',()=>{
  for (const [s,e] of [[min,-1074],[1,0],[2**1021,1021]]) {
    for (const k of [-max,-1,0,min,2,max]) {
      const a=centered(2*s,0,k)
      const b=arc([s,4*s],[5*s,4*s],k)
      tight(a,b,5n,e,0,1)
    }
  }
})

test('rotating about the midpoint and collapsing a chord distinguish tip and interior maxima',()=>{
  // A centered arc with half-chord H has squared radius from the
  // midpoint |H|² (t²+k²)/(1+k²t²). For a fixed turn and common
  // midpoint the difference has the same formula with H replaced by
  // the half-chord difference. Rotating (3,4) to (-3,4) gives length 6.
  const point=centered(0,0,-max)
  assert.equal(checkSweepDrift(graph,point,centered(0,0,min),bound(0,0),0).status,'certified')
  for (const [k,n,e] of [[-min,1n,0],[0.5,1n,0],[1,1n,0],[-2,2n,0],[max,word,971]]) {
    const a=centered(3*min,4*min,k),b=centered(-3*min,4*min,k)
    const d=Math.abs(k)>1?2:1
    tight(a,b,6n*n,e-1074,1,d)
    tight(a,point,5n*n,e-1074,1,d)
    tight(point,b,5n*n,e-1074,1,d)
  }
})

test('both major arc flanks attain exact maxima down to the last permitted split',()=>{
  // The paired displacement traces a circle of half-chord 2k and
  // bulge k. Its center is (3s,0), radius k²+1. The farthest pole
  // (s*(k²+4),0) occurs at t=s/k, hence u=(k+s)/(2k).
  for (const k of [2,512,32768]) for (const s of [-1,1]) {
    const a=centered(2,0,k),x=3*s,y=k*k-1,h=2+2*k
    const b=arc([x-h,y],[x+h,y],k)
    const peak=BigInt(k*k+4)
    const shallow=checkSweepDrift(graph,a,b,bound(peak,0),Math.log2(k))
    assert.equal(shallow.status,'unresolved')
    assert.equal(shallow.witness,undefined)
    tight(a,b,peak,0,k+s,2*k)
  }
})

test('a true violation between all depth-16 samples stays unresolved',()=>{
  // At t=0 both arcs coincide. Every other grid point has |t|>=2^-15,
  // so the radial formula above bounds the gap by 3*2^15 < 2^100.
  // But at t=1/k the x gap alone is (k²-11)/(10k) > 2^100.
  const k=2**1023,K=1n<<1023n
  assert.ok(K*K-11n>10n*K*(1n<<100n))
  const a=centered(1,0,k),b=centered(2,0,k/2)
  const result=checkSweepDrift(graph,a,b,bound(1,100),16)
  assert.equal(result.status,'unresolved')
  assert.equal(result.depth,16)
  assert.equal(result.witness,undefined)
})
