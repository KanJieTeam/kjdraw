// Independent fixture oracle. No SDK, native polygon routines or tessellator.
import {coverage} from './coverage.mjs'

function field(shape, points) {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  const cx = (Math.max(...xs)+Math.min(...xs))/2, cy = (Math.max(...ys)+Math.min(...ys))/2
  const r = Math.max(...xs)-cx
  return (x,y) => {
    const u = Math.abs(x-cx), v = Math.abs(y-cy)
    if (shape === 'disk') return Math.hypot(u,v)-r
    if (shape === 'diamond') return (u+v-r)/Math.SQRT2
    return Math.hypot(Math.max(0,u-r),Math.max(0,v-r))+Math.min(0,Math.max(u,v)-r)
  }
}

function boundary({shape,request}) {
  const [a,b] = request.contours.map(points => field(shape,points))
  switch (request.operation) {
    case 'offset': return (x,y) => a(x,y)-request.distance
    case 'intersection': return (x,y) => Math.max(a(x,y),b(x,y))
    case 'union': return (x,y) => Math.min(a(x,y),b(x,y))
    case 'difference': return (x,y) => Math.max(a(x,y),-b(x,y))
  }
}

// Integrate a circular segment using its chord and signed central angle.
// Sample its actual boundary independently of the kernel's circle centre.
function inspect(vertices, sdf, tolerance) {
  const [x0,y0] = vertices[0]
  let area = 0, error = 0, arcs = 0
  for (let i=0;i<vertices.length;i++) {
    const [x,y,k] = vertices[i], [u,v] = vertices[(i+1)%vertices.length]
    const dx = u-x, dy = v-y, length = Math.hypot(dx,dy)
    if (length <= tolerance) return {failure:'collapsed edge'}
    area += ((x-x0)*(v-y0)-(y-y0)*(u-x0))/2
    const angle = 4*Math.atan(k)
    if (k) {
      arcs++
      const r = length/(2*Math.sin(angle/2))
      area += r*r*(Math.abs(angle)<0.01 ? angle**3*(1/6-angle**2/120+angle**4/5040) : angle-Math.sin(angle))/2
    }
    for (let j=0;j<8;j++) {
      const t = j/8
      const a = k ? Math.sin(t*angle/2)/Math.sin(angle/2) : t
      const phi = (t-1)*angle/2
      error = Math.max(error,Math.abs(sdf(x+a*(dx*Math.cos(phi)-dy*Math.sin(phi)),
        y+a*(dx*Math.sin(phi)+dy*Math.cos(phi)))))
    }
  }
  return {area,error,arcs}
}

export function verify(fixture, result, {canonical=false, chord=false}={}) {
  const {expected,request,tangent} = fixture
  if (result.id!==request.id || typeof result.ok!=='boolean') throw Error('Adapter protocol mismatch')
  if (!result.ok && result.reason==='panic') throw Error('Adapter panic on '+request.id)
  if (!result.ok) return {status:'refused', reason:result.reason, diagnostic:result.diagnostic}
  const checksPassed = [], failures = [], canonicalFailures = []
  const check = (name,ok) => (ok ? checksPassed : failures).push(name)
  const xs = request.contours[0].map(p=>p[0])
  const scale = Math.max(...xs)-Math.min(...xs)+2*Math.abs(request.distance??0)
  const budget = 12*scale*request.tolerance
  const areaError = Math.abs(result.area-expected.area)
  check('analytic area', Number.isFinite(result.area) && result.area>=0 && areaError<=budget)
  const pinch = tangent && result.exteriors===1
  check('components and holes', (result.exteriors===expected.exteriors || pinch) &&
    result.holes===expected.holes)
  let maxObservedError = null, arcs = 0, complete = Array.isArray(result.contours)
  const omitted = ['exact symmetric difference','exhaustive boundary coverage','general arc self-intersection']
  if (complete) {
    const sdf = boundary(fixture)
    let area = 0
    maxObservedError = 0
    check('ring counts',result.contours.length===result.exteriors+result.holes &&
      result.contours.filter(c=>c.hole).length===result.holes)
    for (const {vertices,hole} of result.contours) {
      if (!Array.isArray(vertices) || vertices.length<2 || !vertices.every(v=>Array.isArray(v) &&
        v.length===3 && v.every(Number.isFinite))) { failures.push('invalid vertices'); continue }
      const s = inspect(vertices,sdf,request.tolerance)
      if (s.failure) { failures.push(s.failure); continue }
      if (canonical && (hole ? s.area>=0 : s.area<=0)) canonicalFailures.push('winding')
      if (canonical && new Set(vertices.map(([x,y])=>x+','+y)).size!==vertices.length) canonicalFailures.push('pinch')
      area += (hole?-1:1)*Math.abs(s.area)
      arcs += s.arcs
      maxObservedError = Math.max(maxObservedError,s.error)
    }
    if (!failures.length) {
      const missing = coverage(fixture,result.contours)
      check('reverse boundary probes',missing.length===0)
      failures.push(...missing)
    }
    check('integrated area',Math.abs(area-expected.area)<=budget)
    check('boundary probes',maxObservedError<=request.tolerance)
    if (fixture.shape==='disk' && expected.area>0 && !chord) check('native arcs',arcs>0)
  } else omitted.push('output curves')
  if (!canonical) omitted.push('canonical winding and pinch')
  return {status:failures.length?'silent_wrong':complete?'verified_checked':'unverified',
    checksPassed,omitted,failures,canonicalFailures,areaError,maxObservedError,arcs,
    representation:tangent?(result.cgalComponents===1?'split_from_pinch':pinch?'single_walk':'split_rings'):undefined,
    escalationLevel:result.validation?.escalationLevel??null}
}
