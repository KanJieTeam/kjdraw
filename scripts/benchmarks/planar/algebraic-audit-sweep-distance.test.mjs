import assert from 'node:assert/strict'
import {test} from 'node:test'

const sq=x=>x*x
const det=([x,y],[u,v])=>x*v-y*u

// Exact synthetic circles about the origin. For each CCW arc check the
// half-chord h, then recover its sagitta s from the SIGNED center offset.
// The order of the radii must wrap just once. No two joins are antipodal.
function circle(R,points,halfChords) {
  let wraps=0
  const caps=points.map((a,i)=>{
    const b=points[(i+1)%points.length],h=halfChords[i]
    const [x,y]=a,[u,v]=b
    assert.equal(sq(x)+sq(y),sq(R))
    assert.equal(sq(x-u)+sq(y-v),4n*sq(h))
    for (const other of points.slice(i+1)) assert.notEqual(det(a,other),0n)
    assert.ok(y!==0n && v!==0n)
    const sameHalf=(y<0n)===(v<0n)
    if (sameHalf?det(a,b)<0n:y<0n) wraps++
    const offset=det(a,b)/(2n*h)
    assert.equal(2n*h*offset,det(a,b))
    return [h,R-offset]
  })
  assert.equal(wraps,1)
  return caps
}

function source() {
  return circle(65n,[[63n,16n],[33n,56n],[-63n,16n],[33n,-56n]],[25n,52n,60n,39n])
}

// Put the source tips at (+/-h,0) and its minor arc in 0 <= y <= s.
// If the symmetric Hausdorff distance to its replacement is <= E,
// the replacement is in [-E,s+E] and both tips are within r+E of its
// center (u,v). Thus h²+v² <= (h+|u|)²+v² <= (r+E)².
//
// A sweep of at least pi contains an antipodal pair, so the center
// is also in the strip. It contains the upper or lower vertical pole.
// Upper pole gives h² <= (s+2E)(s+2E-2v) <= (s+2E)(s+4E).
// Lower pole gives h² <= 4E(v+E) <= 4E(s+2E).
// Therefore H >= (sqrt(s²+8h²)-3s)/8 > (h-s)/3 for 0 < s < h,
// since (s+2E)(s+4E) = (s+3E)²-E². Neither tip has to stay put.
const excluded=(h,s,E)=>sq(h)>(s+2n*E)*(s+4n*E)

test('eliminating a free center and radius covers both poles, including equality',()=>{
  for (const [h,s] of [...source(),[24n,4n]]) {
    for (let E=0n;E<=10n;E++) {
      // The continuous maximum above is attained in the relaxed strip
      // constraints at v=-E, r=s+2E. These integer grids include it.
      let best=0n
      for (let v=-E;v<=s+E;v++) for (let r=1n;r<=s+2n*E;r++) {
        if (v+r>s+E && v-r< -E) continue
        const reach=sq(r+E)-sq(v)
        if (reach>best) best=reach
      }
      assert.equal(best,(s+2n*E)*(s+4n*E))
      assert.equal(excluded(h,s,E),best<sq(h))
    }
  }
  // 24² = (4+2*7)(4+4*7). At equality the test is inconclusive.
  assert.equal(excluded(24n,4n,7n),false)
})

test('the weakest atom controls the bound in either traversal direction',()=>{
  const caps=source()
  assert.deepEqual(caps,[[25n,5n],[52n,26n],[60n,40n],[39n,13n]])
  // Reversing the traversal and reflecting preserves CCW and reverses
  // the order of the same four unoriented Hausdorff comparisons.
  const reverse=circle(65n,[[63n,-16n],[33n,56n],[-63n,-16n],[33n,-56n]],[39n,60n,52n,25n])
  assert.deepEqual(reverse,[...caps].reverse())
  for (const ring of [caps,reverse]) {
    const possible=E=>ring.filter(([h,s])=>!excluded(1000n*h,1000n*s,E))
    assert.deepEqual(possible(6794n),[])
    assert.deepEqual(possible(6795n),[[60n,40n]])
  }
})

// With even count and nonzero dyadic turns, an integer magnitude is
// necessary. Otherwise every reduced q+i*p is i modulo 2 and their
// product has odd real part, whereas a smooth simple loop needs zero.
// A semicircle makes its tip tangents parallel. If no new parallel
// pairs are allowed, every strict source minor rules out this escape.
//
// For |k|>=2 a missing pole is within 2 atan(1/|k|) of the arc.
// The opposite pole is present, so every width is at least
// r*(1+cos(2 atan(1/2))) = 8r/5. The two original tips force r>=h-E.
// Thus s+2E >= 8(h-E)/5, or E >= (8h-5s)/18 > h/6.
test('retaining nonparallel tip tangents raises the necessary indexed error',()=>{
  const caps=source()
  // In units of 1/18 the first possible radius is 18h-E.
  const possible=E=>caps.filter(([h,s])=>8n*(18n*h-E)<=5n*(18n*s+2n*E))
  assert.deepEqual(possible(174n),[])
  assert.deepEqual(possible(175n),[[25n,5n]])
  for (const [h,s] of caps) assert.ok(8n*h-5n*s>3n*h)
})

test('four quarters force indexed Hausdorff error above R/8 even below binary64 range',()=>{
  // h=R/sqrt(2), s=R-h. Cancel h² and square two positive sides.
  const quarter=(R,E)=>2n*sq(R*(R+3n*E))>sq((R+2n*E)*(R+4n*E))
  // One unit is 2^-1077, so the first radius is Number.MIN_VALUE.
  for (const R of [8n,1n<<1077n,((1n<<53n)-1n)<<2048n]) {
    assert.ok(quarter(R,R/8n))
    assert.equal(quarter(7n*R,R),false) // R/7 is beyond this relaxation
  }
})

// A second metric keeps vertex identities but allows nearest points
// anywhere on the source circle. E bounds both vertex motion and the
// distance from the new ring to that circle. The whole circle has y<=s.
// Take x along the oriented source chord and y outward. For same-turn
// bulge k=p/q >= 1 the new arc midpoint has height
// (yA+yB+k*(xB-xA))/2. Each endpoint displacement has coefficient
// norm sqrt(1+k²)/2, so k*h-s <= (1+sqrt(1+k²))*E. Dividing by k
// gives the uniform E >= (h-s)/(1+sqrt(2)).
function markedExcluded(h,s,E,p,q) {
  const gap=p*h-q*(s+E)
  return gap>0n && sq(gap)>(sq(p)+sq(q))*sq(E)
}

test('both moving endpoints contribute to the midpoint support bound',()=>{
  for (const [h,s] of source()) assert.ok(markedExcluded(h,s,8n,1n,1n))
  // First cap scaled by eight. Move both tips inward by 68 and down
  // by 51. Equality holds in the local support test at bulge 4/3.
  const h=200n,s=40n,E=85n
  assert.equal(sq(68n)+sq(51n),sq(E))
  assert.equal(4n*(h-68n)-3n*51n,3n*(s+E))
  assert.ok(markedExcluded(h,s,E-1n,4n,3n))
  assert.equal(markedExcluded(h,s,E,4n,3n),false)
})

test('a major arc can leave the unmarked circle exactly unchanged',()=>{
  // Scale the source by 325 and change all four cuts on that same
  // circle. Both simple smooth rings have only the local tangent ties.
  const R=65n*325n
  const caps=circle(R,[[16900n,-12675n],[-16900n,-12675n],[-8804n,-19203n],[8804n,-19203n]],
    [16900n,5200n,8804n,5200n])
  const bulges=[[2n,1n],[1n,8n],[31n,142n],[1n,8n]]
  for (const [i,[h,s]] of caps.entries()) {
    const [p,q]=bulges[i]
    assert.equal(s*q,h*p)
  }
  // The unions coincide, yet any assignment of the first arc incurs
  // positive indexed error. 31/142 deliberately leaves the dyadic
  // domain. This counterexample concerns the sweep condition alone.
  assert.ok(source().every(([h,s])=>excluded(325n*h,325n*s,2208n)))
})
