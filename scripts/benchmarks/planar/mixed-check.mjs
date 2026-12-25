// Independent cross-check of projected curves. Work locally to prevent
// world-coordinate rounding at every probe. No KJDraw helper is imported.
import assert from 'node:assert/strict'

function inspect(contours, [ox,oy], tolerance, exactLines) {
  assert.ok(Array.isArray(contours), 'missing contours')
  const segments = []
  let holes = 0, area = 0, perimeter = 0, arcs = 0
  for (const {hole,vertices} of contours) {
    assert.equal(typeof hole,'boolean')
    assert.ok(Array.isArray(vertices) && vertices.length >= 2, 'short ring')
    assert.ok(vertices.every(v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)), 'invalid vertex')
    assert.equal(new Set(vertices.map(([x,y]) => x+','+y)).size,vertices.length,'repeated vertex')
    holes += Number(hole)
    let signed = 0
    for (const [i,[x,y,k]] of vertices.entries()) {
      const [u,v] = vertices[(i+1) % vertices.length]
      const dx = u-x, dy = v-y, length = Math.hypot(dx,dy)
      assert.ok(length > tolerance || (exactLines && k===0 && length>0),'collapsed segment')
      signed += ((x-ox)*(v-oy) - (y-oy)*(u-ox))/2
      const a = 4*Math.atan(k)
      const e = {x:x-ox, y:y-oy, dx, dy, k, hole, length}
      if (k) {
        arcs++
        // Avoid cancellation near a full turn. Keep the radius signed for perimeter.
        const r = Math.abs(k)>1 ? length*((k+1/k)/4) : length/(2*Math.sin(a/2))
        const cap = Math.abs(a) < 0.01 ? a**3*(1/6-a*a/120+a**4/5040) : a-Math.sin(a)
        signed += r*r*cap/2
        const f = (1/k-k)/4
        Object.assign(e,{cx:dx/2-dy*f, cy:dy/2+dx*f, r:Math.abs(r), sweep:Math.abs(a)})
        perimeter += r*a
      } else perimeter += length
      segments.push(e)
    }
    assert.ok(Number.isFinite(signed) && (hole ? signed < 0 : signed > 0), 'invalid winding')
    area += signed
  }
  return {segments,holes,exteriors:contours.length-holes,area,arcs,perimeter}
}

// Rational circular interpolation, including lines when k = 0.
function sample({x,y,k,dx,dy}, t) {
  const s = 1-t, w = 1+k*k, m = 1-k*k
  const denominator = w*(s*s+t*t)+2*s*t*m
  const along = t*(t*w+s*m)/denominator, normal = 2*s*t*k/denominator
  return [x+along*dx+normal*dy, y+along*dy-normal*dx]
}

function distance(px,py,edge) {
  const {x,y,k,dx,dy,cx,cy,r,sweep,length} = edge
  const a = px-x, b = py-y
  if (!k) {
    const t = Math.min(1,Math.max(0,(a*dx+b*dy)/(length*length)))
    return Math.hypot(a-t*dx,b-t*dy)
  }
  const phi = Math.atan2(Math.sign(k)*(cy*a-cx*b),cx*(cx-a)+cy*(cy-b))
  if ((phi<0 ? phi+2*Math.PI : phi) > sweep) return Math.min(Math.hypot(a,b),Math.hypot(a-dx,b-dy))
  // Rationalize the radius subtraction for shallow arcs.
  return Math.abs(a*(a-2*cx)+b*(b-2*cy))/(r+Math.hypot(a-cx,b-cy))
}

function directed(from,to) {
  let max = 0
  for (const e of from.segments) {
    for (let j=0; j<8; j++) {
      const [px,py] = sample(e,j/8)
      let best = Infinity
      for (const f of to.segments) {
        if (e.hole !== f.hole) continue
        if (Math.abs(px-f.x) > f.length*(1+Math.abs(f.k))+best ||
            Math.abs(py-f.y) > f.length*(1+Math.abs(f.k))+best) continue
        best = Math.min(best,distance(px,py,f))
        if (best === 0) break
      }
      max = Math.max(max,best)
    }
  }
  return max
}

// A tiny reference *line* also needs a check when the engine deleted
// it. CGAL may split arcs at their extrema, so those reference pieces
// do not themselves imply a short line. Engine arcs keep the old floor.
function hasShortLine(contours,tolerance) {
  return contours.some(({vertices:v})=>v.some(([x,y,k],i)=>{
    const [u,w]=v[(i+1)%v.length]
    return k===0 && Math.hypot(u-x,w-y)<=tolerance
  }))
}

export function judge(request, oracle, output, certifyShortLines) {
  const {id,tolerance,contours} = request
  const anchor = contours[0][0]
  let expected, actual, shortLineProof
  const errors = {}
  try {
    assert.equal(oracle.id,id,'CGAL id mismatch')
    assert.ok(oracle.ok === true,oracle.reason || 'CGAL failed')
    expected = inspect(oracle.contours,anchor,0)
    assert.equal(oracle.exteriors,expected.exteriors,'CGAL exterior count')
    assert.equal(oracle.holes,expected.holes,'CGAL hole count')
    assert.ok(Number.isFinite(oracle.area) && oracle.area >= 0 &&
      Math.abs(expected.area-oracle.area) <= tolerance*Math.max(1,expected.perimeter),'CGAL area')
  } catch (err) { errors.oracle = err.message }
  try {
    if (output.refusal) errors.refusal = output.refusal
    else {
      assert.ok(!output.error,output.error)
      assert.ok(Number.isFinite(output.area) && output.area >= 0,'invalid area')
      if (certifyShortLines && !errors.oracle &&
          (hasShortLine(output.contours,tolerance) || hasShortLine(oracle.contours,tolerance))) {
        shortLineProof=certifyShortLines()
        assert.equal(shortLineProof.status,'verified_exact','uncertified short line')
      }
      actual = inspect(output.contours,anchor,tolerance,shortLineProof?.status==='verified_exact')
    }
  } catch (err) { errors.engine = err.message }
  if (errors.oracle || errors.engine || errors.refusal) return {errors}
  const failures = []
  if (actual.holes !== expected.holes || actual.exteriors !== expected.exteriors) failures.push('topology')
  if (!actual.arcs && expected.arcs) failures.push('arc loss')
  const areaBudget = tolerance*Math.max(1,expected.perimeter)
  const areaError = Math.abs(output.area-oracle.area)
  const integralError = Math.abs(actual.area-oracle.area)
  if (!(areaError <= areaBudget && integralError <= areaBudget)) failures.push('area')
  const forward = directed(actual,expected), reverse = directed(expected,actual)
  if (!(forward <= tolerance)) failures.push('engine to CGAL')
  if (!(reverse <= tolerance)) failures.push('CGAL to engine')
  if (failures.length) errors.mismatch = failures
  return {errors,...(shortLineProof?{shortLineProof}:{}),areaError,integralError,areaBudget,forward,reverse,
    arcs:actual.arcs,holes:actual.holes,exteriors:actual.exteriors}
}

export function exitCode({errors}) {
  return (errors.oracle ? 2 : 0) | (errors.engine || errors.refusal || errors.mismatch ? 1 : 0)
}
