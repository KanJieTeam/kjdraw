// An atomwise lower bound, independent of the placement of the
// projected vertices. Distance is max_i Hausdorff(actual atom i,
// projected atom i). It is NOT Hausdorff distance of the two unions.
import {binary,ensure,surd} from './algebraic-audit-geometry.mjs'

// Hypotheses for applying the turning theorem: the path is a simple
// cycle of distinct vertices and edges in a certified embedding. At
// each join the incident outward rays are opposite. A projected image
// must retain those classes, the embedding and the turn of each arc.
//
// Subdividing every arc of the smooth Jordan curve finely enough
// yields a simple inscribed polygon. At each polygon vertex the turn
// equals half of each adjacent subarc sweep added together, including
// at the old joins. Hence the signed sweeps sum to +/- one turn.
// Thus for any such simple smooth path with signed dyadic bulges,
// sum atan(k_i) = +/- pi/2. The real part of product(q_i + i p_i)
// vanishes for reduced signed dyadics k_i=p_i/q_i.
//
// SAME SIGN, EVEN COUNT >= 4. Reverse traversal to make k_i>0.
// Set aside the largest arc. All other magnitudes are strictly below
// one, as their angles, plus the largest, sum to pi/2. In the product
// X+iY of the remaining odd number of factors every q_i is even,
// every p_i odd. Thus Y is odd. Each term of X contains some q_i,
// hence is divisible by the smallest denominator d (powers of two).
// The last bulge X/Y is dyadic, so Y divides X and d divides X/Y.
// Yet X/Y = cot(sum of the remaining angles) < 1/k_j <= d for
// a remaining arc j with denominator d. A positive multiple of d
// is impossible. This excludes even major arcs and arbitrary positions.
//
// EITHER SIGN, EVEN COUNT. If there are no lines and all magnitudes
// are below two, nonintegers reduce to i modulo two, integers to 1+i.
// If zero or one magnitudes equal one the real part stays odd. Thus
// there must be at least two semicircles. This argument also works
// for a reversed circuit and makes no assumption about its convexity.
export function checkSweepPath(graph,initial,labels,path) {
  ensure(Array.isArray(path) && path.length>=3 && path.length<=graph.edges.length,
    'invalid sweep path')
  const vertices=new Set(),edges=new Set()
  const at=h=>graph.edges[h>>1][h%2?'to':'from']
  let dir=0
  for (let i=0;i<path.length;i++) {
    const h=path[i],j=path[(i+1)%path.length]
    for (const t of [h,j]) ensure(Number.isSafeInteger(t) && t>=0 && t<2*graph.edges.length,
      'invalid sweep index')
    ensure(!edges.has(h>>1) && !vertices.has(at(h)),'repeated sweep edge or vertex')
    edges.add(h>>1)
    vertices.add(at(h))
    ensure(at(h^1)===at(j) && labels[h^1]===-labels[j],'broken smooth cycle')
    const turn=Math.sign(initial[h>>1])*(h%2?-1:1)
    ensure(turn && (!dir || turn===dir),'inconsistent sweep turn')
    dir=turn
  }
  return dir
}

// A separate way to obtain exactly one turn of clockwise arcs. Require
// the entire positive shell of a bounded face, a simple Jordan curve
// with four cusps. The outward tangent at the start of a clockwise arc
// agrees with the reverse tangent at the previous end. Subdivide finely
// into chords. If the two adjacent subarcs have positive sweep magnitudes
// a,b, the turn at a cusp is +pi-(a+b)/2, at an ordinary subdivision
// point it is -(a+b)/2. The inscribed polygon is simple for sufficiently
// fine subdivision: the two arms at each cusp lie on opposite sides of
// their common tangent, and separated compact subarcs stay disjoint.
// Its signed turn is +2pi, so 4pi minus the total magnitudes is +2pi.
// Apply the same four-positive-dyadics contradiction as above. A hole
// would give a different total. No relaxed width bound is inferred here.
export function fourCusps(graph,initial,labels,path) {
  if (!Array.isArray(path) || path.length!==4) return false
  const edges=new Set(),starts=new Set()
  const at=h=>graph.edges[h>>1][h%2?'to':'from']
  for (const h of path) {
    if (!Number.isSafeInteger(h) || h<0 || h>=2*graph.edges.length) return false
    const k=initial[h>>1]
    if (!Number.isFinite(k) || (h%2?-k:k)>=0) return false
    edges.add(h>>1)
    starts.add(at(h))
  }
  if (edges.size!==4 || starts.size!==4) return false
  for (const [i,h] of path.entries()) {
    const j=path[(i+1)%4]
    if (at(h^1)!==at(j) || !labels[j] || labels[h^1]!==labels[j]) return false
  }
  return graph.faces.some(({shell})=>{
    const walk=Number.isSafeInteger(shell) && graph.walks[shell]
    return walk?.length===4 && path.every((h,i)=>walk[i]===h)
  })
}

function read(value,positive=false) {
  const {mantissa,exponent}=value
  ensure(Object.keys(value).length===2 && typeof mantissa==='string' &&
    /^(0|[1-9][0-9]{0,15})$/.test(mantissa) && Number.isSafeInteger(exponent) &&
    exponent>=-20000 && exponent<=2048,'invalid sweep distance')
  const n=BigInt(mantissa)
  ensure(n?!!(n&1n):!positive && !exponent,'noncanonical sweep distance')
  return [n,exponent]
}

// Compare squared length to the square of the submitted bound.
// The two endpoints need not live in the same quadratic field.
// Compare A + B sqrt(r) and -(C + D sqrt(r)) sqrt(s) by squaring
// only on a common signed half-line.
function checkChord(graph,i,[m,e]) {
  const {from,to}=graph.edges[i]
  const [p,q]=[from,to].map(id=>{
    const {x,y,w,r,u,v}=graph.points[id]
    return {x:BigInt(x),y:BigInt(y),w:BigInt(w),r:BigInt(r),u:BigInt(u),v:BigInt(v)}
  })
  const x=p.x*q.w-q.x*p.w,y=p.y*q.w-q.y*p.w
  const a=p.u*q.w,b=p.v*q.w,c=-q.u*p.w,d=-q.v*p.w
  const scale=1n<<BigInt(2*Math.max(0,graph.exponent-e))
  const target=(m*p.w*q.w)**2n<<BigInt(2*Math.max(0,e-graph.exponent))
  const A=scale*(x*x+y*y+(a*a+b*b)*p.r+(c*c+d*d)*q.r)-target
  const B=2n*scale*(x*a+y*b),C=2n*scale*(x*c+y*d),D=2n*scale*(a*c+b*d)
  const l=surd(A,B,p.r),r=q.r?surd(C,D,p.r):0
  const cmp=l*r>=0?l||r:l*surd(A*A+B*B*p.r-q.r*(C*C+D*D*p.r),
    2n*(A*B-q.r*C*D),p.r)
  ensure(cmp>=0,'overstated sweep chord')
}

const S=1n<<1075n
function range(k) {
  ensure(Number.isFinite(k) && Math.abs(k)<=1,'uncovered sweep magnitude')
  const [m,e]=binary(Math.abs(k)),v=m<<BigInt(e+1075)
  // Half of the spacing above k, also valid below a power of two.
  const d=1n<<BigInt(Math.max(0,v.toString(2).length-54))
  return [v>d?v-d:0n,v+d]
}

// An arc's minimum width W is its sagitta, b L/2 for absolute
// bulge b and chord length L. For a minor arc the two tips and apex
// form a triangle whose shortest altitude is W. For a major arc one
// extremum along any diameter lies on the arc. The other extreme of
// the circle is within half the complementary angle of some arc point.
// Equality holds in the chord-normal direction. Thus W/D = b/2 for
// b<=1 and b^2/(1+b^2) for b>=1, with D the set diameter.
//
// Width and diameter each change by <= 2 delta under Hausdorff
// perturbation delta. Delta includes the verified true-tip motion.
// A line requires W <= 2 delta. A semicircle requires
// W+2 delta >= (D-2 delta)/2. An arc with |k|>=2 requires
// W+2 delta >= 4(D-2 delta)/5. Use D>=L in the last two tests.
// For each alternative, count atoms that cannot be ruled out. A
// two-semicircle escape needs two different attainable widths.
export function verifySweepBound(raw,graph,network,base,initial,labels,path,proof) {
  checkSweepPath(graph,initial,labels,path)
  ensure(!(path.length%2),'even sweep required')
  const {chords,lower,circular}=proof
  ensure(Object.keys(proof).length===3 && Array.isArray(chords) && chords.length===path.length,
    'invalid sweep certificate')
  const [m,e]=read(circular,true)
  const [f,g]=lower===null?[0n,0]:read(lower,true)
  const lengths=path.map((h,i)=>{
    const value=read(chords[i])
    checkChord(graph,h>>1,value)
    return value
  })
  const unit=Math.min(-7216,e,g,...lengths.map(t=>t[1]))
  const arcError=m<<BigInt(e-unit),allError=f<<BigInt(g-unit)
  ensure(allError<=arcError,'inconsistent sweep bounds')
  const tips=new Map(network.correspondence.edges.map(({edge,tip})=>[edge,tip]))
  let halves=0
  for (const [j,h] of path.entries()) {
    const i=h>>1,[n,k]=lengths[j],L=n<<BigInt(k-unit)
    let tip=0n
    if (tips.has(i)) {
      const {source,evidence:{bits}}=network.angles[tips.get(i)]
      const [r,t]=binary(raw[source].radius)
      tip=r<<BigInt(t+3-bits-unit)
    }
    const [lo,hi]=range(base.bulges[i])
    // Width scaled by 2*S, diameter bounded below by L.
    if (lower && lo*L<=4n*S*(allError+tip)) {
      // Either endpoint can move by tip. For the true arc sagitta
      // H and radius R, chord^2 = 4 H (2R-H) <= 8 R H.
      ensure(tips.has(i) && L>2n*tip,'unproved line separation')
      const {source}=network.angles[tips.get(i)]
      const [r,t]=binary(raw[source].radius)
      const R=r<<BigInt(t-unit)
      ensure((L-2n*tip)**2n>16n*R*allError,'unproved direct line separation')
    }
    const delta=arcError+tip,upper=hi*L+4n*S*delta,diameter=2n*S*(L-2n*delta)
    ensure(5n*upper<4n*diameter,'unproved major arc separation')
    // A sharper test for a semicircle uses the strip [-delta,s+delta]
    // about the minor arc with ends (+/-h,0) and sagitta s<=hi*h/S.
    // Both old tips lie in the new disk enlarged by delta, so if
    // its center has height v, h²+v² <= (radius+delta)². Its center
    // lies in the strip (average of the two new tips), as does at
    // least one vertical pole. Substituting either radius<=s+delta-v
    // or radius<=v+delta gives h² <= (s+2 delta)(s+4 delta).
    // Divide by h² before using the certified lower bound L/2 on h.
    if (hi>=S || (S*L)**2n<=(hi*L+4n*S*delta)*(hi*L+8n*S*delta)) halves++
  }
  ensure(halves<2,'unproved semicircle separation')
  return {halves}
}
