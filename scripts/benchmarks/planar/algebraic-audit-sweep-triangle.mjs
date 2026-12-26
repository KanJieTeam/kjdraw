// The caller has checked the original signed tangent classes. Only the
// incidence and turn of each atom are needed to realize the smooth loop.
const triple=a=>Array.isArray(a) && a.length===3

function turn(graph,base,i) {
  const k=base.bulges[i]
  if (!Number.isFinite(k)) return 0
  if (k) return Math.sign(k)
  // A rounded zero alone cannot distinguish a line from an underflowed arc.
  const use=graph.edges[i].uses?.[0]
  const source=use && graph.sources?.[use.source]
  if (!source) return 0
  let sign
  if (Number.isFinite(source.bulge)) sign=Math.sign(source.bulge)
  else if (typeof source.clockwise==='boolean') sign=source.clockwise?-1:1
  else return 0
  return use.reverse?-sign:sign
}

// (-3,0), (3,0), (0,4) with bulges 3/4, 1/2, 1/2 trace the circle
// centered at (0,7/8) of radius 25/8 exactly once. The chords have
// lengths 6,5,5 and (4+3i)(2+i)^2 = 25i.
function triangle(a,b) {
  // Fit the long chord on a power-of-two grid. Rounding chooses only
  // the translation and complex multiplier, never individual vertices.
  const bits=new DataView(new ArrayBuffer(8))
  bits.setFloat64(0,Math.max(...a.map(Math.abs),...b.map(Math.abs)))
  const exponent=(bits.getUint16(0)>>4)-1023
  const unit=2**(exponent-50)
  const [x,y]=a.map(t=>t/unit),[u,v]=b.map(t=>t/unit)
  const cx=Math.round((x+u)/2),cy=Math.round((y+v)/2)
  let dx=Math.round((u-x)/6)
  const dy=Math.round((v-y)/6)
  if (!dx && !dy) dx=1 // Even coincident rounded ends need a nonzero chord.
  // With endpoint magnitudes at most 2^51 grid units, even the tip
  // uses at most (1+4/3)*2^51 + 3 < 2^53 units. Cap the common scale
  // so that every integer coefficient times scale is finite and exact.
  const scale=Math.min(unit,2**971)
  return [[cx-3*dx,cy-3*dy],[cx+3*dx,cy+3*dy],[cx-4*dy,cy+4*dx]]
    .map(pair=>pair.map(t=>t?t*scale:0))
}

export function triangleImage(graph,base,path) {
  if (!triple(graph?.points) || !triple(graph.edges) || !triple(base?.bulges) ||
    !triple(base.points) || !triple(path)) return null
  for (const h of path) if (!Number.isSafeInteger(h) || h<0 || h>=6) return null
  for (const p of base.points) if (!Array.isArray(p) || p.length!==2 ||
    !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null
  const vertex=h=>graph.edges[h>>1]?.[h%2?'to':'from']
  const ids=new Set(),signs=[]
  let sense=0
  for (const [j,h] of path.entries()) {
    const i=h>>1,v=vertex(h)
    if (!Number.isSafeInteger(v) || v<0 || v>=3 || ids.has(v) ||
      vertex(h^1)!==vertex(path[(j+1)%3])) return null
    ids.add(v)
    const sign=turn(graph,base,i),directed=h%2?-sign:sign
    if (!directed || sense && directed!==sense) return null
    sense=directed
    signs[i]=sign
  }
  // Assign the largest sweep to the largest original magnitude. Break
  // ties by edge id, independently of the start and sense of the path.
  const magnitudes=base.bulges.map(Math.abs)
  const long=magnitudes.indexOf(Math.max(...magnitudes))
  const bulges=signs.map((s,i)=>s*(i===long?3/4:1/2))
  // Place that chord in its CCW direction even if its ends rounded together.
  const h=2*long+Number(bulges[long]<0)
  const a=vertex(h),b=vertex(h^1)
  const [left,right,tip]=triangle(base.points[a],base.points[b])
  const points=[0,1,2].map(v=>v===a?left:v===b?right:tip)
  return {points,bulges}
}
