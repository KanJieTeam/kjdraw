import assert from 'node:assert/strict'
import test from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {auditRounding,replayRounding} from './algebraic-audit-round.mjs'
import {suites} from './algebraic-audit-suites.mjs'

// Zero-based rows 4, 6 and 10 of mixtures/combination/295, before translation.
// Relative to T=(3,3), the first two centers are -(4,3)/8 and (4,3)/4.
// Their radii add to the center distance 15/8. Both arcs run clockwise,
// so the outgoing tangents at T point along (3,-4) and (-3,4).
const rows=[[3,3,-2,2,3],[3,3,-2,5,3],[0,0,-.25,4,4]],offset=2**28

// The cutter's center relative to T is (11,-19)/4. Subtracting the
// circle equations gives -26x+35y=24 and -7x+22y=12 in this frame.
// The other roots lie above the first arc's chord and beyond the
// cutter's right end, respectively. P and Q are in drawing coordinates.
function drawing(d,omit=-1) {
  const raw=rows.filter((_,i)=>i!==omit).map(([x,y,k,u,v])=>[x+d,y-d,k,u+d,v-d])
  const sources=raw.map(([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge}))
  const points=[],edges=[],faces=[{shell:null,holes:[0]}]
  function point(x,y,w=1,u=0,v=0) {
    return points.push({x:String(x+d*w),y:String(y-d*w),w:String(w),
      u:String(u),v:String(v),r:u?'2569':'0'})-1
  }
  const T=point(3,3)
  const P=omit!==0 && omit!==2 ? point(16501,23338,7604,-35,-26) : null
  const Q=omit!==1 && omit!==2 ? point(228,285,82) : null
  const paths=[]
  if (omit!==0) paths.push([T,P,point(2,3)])
  if (omit!==1) paths.push([T,Q,point(5,3)])
  if (omit!==2) paths.push([point(0,0),P,Q,point(4,4)])
  for (const [source,ids] of paths.entries()) {
    const route=ids.filter(i=>i!==null)
    for (let i=1;i<route.length;i++)
      edges.push({from:route[i-1],to:route[i],uses:[{source,reverse:false}]})
  }
  let walks
  if (omit===-1) {
    walks=[[0,9,8,2,3,10,6,7,12,13,5],[1,4,11]]
    faces.push({shell:1,holes:[]})
  } else walks=omit===2?[[0,1,2,3]]:[[0,5,4,2,3,6,7,1]]
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources,points,edges,walks,faces}
  return {raw,graph}
}

// Compare each candidate midpoint p/q with an exact positive value < 4.
// All six values are irrational or have an odd denominator factor of 41.
function nearest(bits,below) {
  const d=1n<<BigInt(bits)
  let lo=0n,hi=4n*d
  while (lo<hi) {
    const m=(lo+hi)>>1n
    if (below(2n*m+1n,2n*d)) lo=m+1n
    else hi=m
  }
  return Number(lo)*2**-bits
}

function expected(d) {
  // Translation leaves T exact but changes the cut spacing to 2^-24
  // in x and 2^-25 in y. Round local offsets on those grids directly.
  const greater=(a,b)=>a>0n && a*a>2569n*b*b
  const P=[nearest(d?24:52,(p,q)=>greater(16501n*q-7604n*p,35n*q)),
    nearest(d?25:51,(p,q)=>greater(23338n*q-7604n*p,26n*q))]
  const Q=[nearest(d?24:51,(p,q)=>114n*q>41n*p),
    nearest(d?25:51,(p,q)=>285n*q>82n*p)]
  // For unsigned sweep s, cot(s/2) = dot(tangent,chord)/-cross(tangent,chord).
  // Substitution gives (sqrt(2569)-109)/96 and 14/3. Compare these to
  // (1-k²)/(2k), strictly decreasing in the positive bulge magnitude k.
  const a=nearest(52,(p,q)=>greater(48n*(q*q-p*p)+109n*p*q,p*q))
  const b=nearest(56,(p,q)=>3n*(q*q-p*p)>28n*p*q)
  return {P,Q,a,b}
}

// Rotate the rounded chord by twice atan(k) using (1+i*k)^2.
// The powers of two clear every denominator in either frame.
function tangent([x,y],k) {
  const dx=BigInt((x-3)*2**52),dy=BigInt((y-3)*2**52)
  const n=BigInt(k*2**56),d=1n<<56n,c=d*d-n*n,s=2n*n*d
  return [c*dx-s*dy,s*dx+c*dy]
}

function checkAngle(external,[x,y],[u,v],far) {
  // Negate the second ray to align the original opposite senses.
  const det=y*u-x*v,p=det<0n?-det:det,q=-x*u-y*v
  assert.ok(0n<p && p<q)
  let a=p,b=q
  while (b) [a,b]=[b,a%b]
  assert.ok(external,'missing deflection at T')
  const {radians}=external
  const lo=BigInt(radians.lo),hi=BigInt(radians.hi),bits=far?93n:119n
  assert.deepEqual(external,{pair:[0,4],cross:String(p/a),dot:String(q/a),
    radians:{lo:String(lo),hi:String(hi),exponent:-Number(bits)}})
  assert.ok(hi>lo && hi-lo<=6n)
  // For t=p/q, t-t³/3 < atan(t) < t-t³/3+t⁵/5. Check a full guard
  // tick at both ends. The cubic term matters at the translated scale.
  const den=15n*q**5n,lower=5n*p*q*q*(3n*q*q-p*p)
  assert.ok((lo+1n)*den < (lower<<bits))
  assert.ok(((lower+3n*p**5n)<<bits) < (hi-1n)*den)
  const [min,scale]=far?[566717n,10n**13n]:[467195n,10n**21n]
  assert.ok((min<<bits)<lo*scale && hi*scale<((min+1n)<<bits))
}

test('combination/295 needs both tangent arcs and the cutter to lose external tangency',()=>{
  const {raw}=[...suites.mixtures[0]()].find(c=>c.id==='combination/295')
  assert.deepEqual(drawing(offset).raw,[raw[4],raw[6],raw[10]])
  for (const omit of [0,1,2]) {
    const {raw,graph}=drawing(offset,omit)
    const {contacts,tangencies}=auditNetwork(raw,graph)
    assert.deepEqual([contacts,tangencies],[1,Number(omit===2)])
    const {counts,deflection}=auditRounding(raw,graph).tangents
    assert.equal(deflection.external,null)
    if (omit===2) {
      assert.equal(deflection.same,null)
      assert.deepEqual([counts.parallelBefore,counts.parallelAfter,counts.lost],[1,1,0])
    }
  }
})

test('combination/295 cut rounding magnifies external deflection from 4.672e-16 to 5.667e-8 radians',()=>{
  for (const d of [0,offset]) {
    const {raw,graph}=drawing(d)
    const {supports,contacts,tangencies,topology}=auditNetwork(raw,graph)
    assert.deepEqual([supports,contacts,tangencies],[3,3,1])
    const proof=auditRounding(raw,graph)
    assert.deepEqual(proof.topology,topology)
    const {counts,labels,deflection}=proof.tangents
    assert.deepEqual([counts.parallelBefore,counts.sameSupport,counts.lost,counts.sameSupportLost],
      [5,4,5,4])
    assert.equal(labels.before[0],-labels.before[4])
    assert.notEqual(Math.abs(labels.after[0]),Math.abs(labels.after[4]))
    const {P,Q,a,b}=expected(d),{points,bulges}=proof.projection
    assert.deepEqual(points.slice(0,3),[[3+d,3-d],[P[0]+d,P[1]-d],[Q[0]+d,Q[1]-d]])
    assert.deepEqual([bulges[0],bulges[2]],[-a,-b])
    if (d) {
      // TQ = 3(-6,13)/82. Rounding Q alone turns this short chord by
      // atan(14/251658243), about 5.5631e-8 rad. Both frames use the
      // same rounded bulge, so its rotation cancels between frames.
      const [x,y]=Q.map(v=>(v-3)*2**25)
      assert.deepEqual([-6*y-13*x,13*y-6*x],[14,251658243])
    }
    checkAngle(deflection.external,tangent(P,a),tangent(Q,b),d!==0)
    assert.deepEqual(replayRounding(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
  }
})
