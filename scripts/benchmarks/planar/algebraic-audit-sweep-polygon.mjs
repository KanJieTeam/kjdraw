// Each row is [x,y,bulge] for the outgoing CCW arc. Radii in units
// of 1/16 for 5 through 13 arcs are 11050, 292825, 1132625,
// 141578125 and 5804703125.
// For successive A,B relative to the center and bulge k,
// 2k(A+B) + (1-k²) left(B-A) = 0.
const centers16=new Map([[5,[8,6]],[7,[7,8]],[9,[-1,8]],[11,[5,-4]],[13,[3,-4]],
  [15,[1,0]],[17,[-1,-8]]])
const templates=new Map([
  [5,[
    [130,-678,4/32],[438,-534,8/32],[688,66,9/32],
    [256,642,16/32],[-687,66,16/32]
  ]],
  [7,[
    [-8148,16388,16/128],[-14980,10514,24/128],[-18148,-2362,32/128],
    [-8148,-16387,36/128],[10860,-14731,29/128],[18284,-811,32/128],
    [10860,14732,36/128]
  ]],
  [9,[
    [-49261,50838,8/256],[-55213,44302,32/256],[-69661,12588,64/256],
    [-49261,-50837,72/256],[22739,-67037,32/256],[51971,-48063,33/256],
    [68867,-16383,32/256],[68339,18463,64/256],[22739,67038,72/256]
  ]],
  // Replace one 9/32 turn in the nine-arc circle by three turns.
  // (256+33i)(512+59i)(32+i) = 128125(32+9i).
  [11,[
    [1389180,8738906,16/512],[289180,8843906,64/512],[-3965820,7910156,128/512],
    [-8778320,1113281,66/512],[-8195408,-3336703,59/512],[-5869392,-6621823,16/512],
    [-4998320,-7301719,64/512],[-908520,-8801869,66/512],[3526680,-8115469,64/512],
    [6971680,-5449219,128/512],[8409180,2753906,144/512]
  ]],
  // Split the second 9/32 sweep as well. A common rotation and scale
  // put all 13 vertices on an integer grid under 30 bits per axis.
  [13,[
    [337053633,-134217344,16/512],[351153633,-91162344,64/512],
    [352098633,87441406,128/512],[123536133,341113281,66/512],
    [-59709435,357846657,59/512],[-212048379,294372097,16/512],
    [-247083867,265648281,64/512],[-343898067,115557631,66/512],
    [-356358867,-68027969,64/512],[-280713867,-229824219,128/512],
    [34473633,-361152344,66/512],[207226785,-297786008,59/512],
    [317697441,-175179288,16/512]
  ]]
])

// Generate the longer circles by exact complex rotations. For k=p/q
// the turn is 4 atan(k), so the multiplier is (q+ip)^4/(q²+p²)^2.
// Check every division before reducing the result back to binary64.
function extend(x,y,turns) {
  const [cx,cy]=centers16.get(turns.length).map(BigInt)
  let u=16n*BigInt(x)-cx,v=16n*BigInt(y)-cy
  const rows=[]
  for (const p of turns.map(BigInt)) {
    if ((u+cx)%16n || (v+cy)%16n) throw Error('off-grid circle')
    const a=Number((u+cx)/16n),b=Number((v+cy)/16n)
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) throw Error('large circle')
    rows.push([a,b,Number(p)/2048])
    const r=2048n**2n-p*p,s=4096n*p,d=r*r+s*s,c=r*r-s*s,t=2n*r*s
    const U=u*c-v*t,V=v*c+u*t
    if (U%d || V%d) throw Error('nonintegral circle turn')
    u=U/d
    v=V/d
  }
  if (u+cx!==16n*BigInt(x) || v+cy!==16n*BigInt(y)) throw Error('open circle')
  templates.set(turns.length,rows)
}
extend(1218639708911,-1306105503600,[121,464,264,256,64,236,172,264,64,256,256,264,236,64,256])
extend(14828015179989,172638916775587,[121,48,264,146,264,256,64,236,172,264,64,256,256,264,236,64,256])

// CCW templates for disconnected circles and for placing trees on a
// ring. Keep the coordinates integral until the whole component fits.
export function ringTemplate(n) {
  if (n===2) return [[0,-1,1],[0,1,1]]
  if (n===3) return [[0,0,0.5],[24,32,0.75],[-24,32,0.5]]
  return templates.get(n)?.map(p=>p.slice())
}

export function ringCenter16(n) {
  if (n===2) return [0,0]
  if (n===3) return [0,400]
  return centers16.get(n)?.slice()
}

function turn(graph,base,i) {
  const k=base.bulges[i]
  if (!Number.isFinite(k)) return 0
  if (k) return Math.sign(k)
  // A zero may be a line or an arc whose bulge underflowed.
  const use=graph.edges[i].uses?.[0]
  const source=use && graph.sources?.[use.source]
  if (!source) return 0
  let sign
  if (Number.isFinite(source.bulge)) sign=Math.sign(source.bulge)
  else if (typeof source.clockwise==='boolean') sign=source.clockwise?-1:1
  else return 0
  return use.reverse?-sign:sign
}

function bounds(points) {
  let span=0
  const center=[0,1].map(d=>{
    const values=points.map(p=>p[d])
    const lo=Math.min(...values),hi=Math.max(...values)
    span=Math.max(span,hi-lo)
    return (lo+hi)/2
  })
  return {center,span}
}

function place(rows,points) {
  // Normalize before subtracting even when the bounds are opposite
  // finite extremes. Each target coordinate uses at most 2^51 units.
  const peak=Math.max(...points.flat().map(Math.abs))
  const unit=2**Math.max(-1074,Math.floor(Math.log2(peak))-50)
  const target=bounds(points.map(p=>p.map(t=>t/unit))),model=bounds(rows)
  // Round only the common power-of-two multiplier and translation.
  // Even a collapsed target gets one full copy of the integer template.
  let step=2**Math.min(53,Math.max(0,Math.round(Math.log2(target.span/model.span))))
  // The logarithm selects a trial scale only. Bound the actual integer
  // span directly so an inaccurate logarithm cannot lose a grid bit.
  while (step*model.span>2**53) step/=2
  const shift=target.center.map((t,d)=>Math.round(t-step*model.center[d]))
  // The scaled half-span is at most 2^52 units, so every translated
  // integer fits in 53 bits. Cap the unit to keep the product finite.
  const scale=Math.min(unit,2**971)
  return rows.map(([x,y])=>[x,y].map((t,d)=>(shift[d]+step*t)*scale || 0))
}

// The caller has certified the original signed tangent classes.
export function polygonImage(graph,base,path) {
  const n=path?.length,rows=templates.get(n)
  if (!rows || ![path,graph?.points,graph?.edges,base?.points,base?.bulges]
    .every(a=>Array.isArray(a) && a.length===n)) return null
  for (const p of base.points) if (!Array.isArray(p) || p.length!==2 ||
    !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null
  for (const h of path) if (!Number.isSafeInteger(h) || h<0 || h>=2*n) return null
  const vertex=h=>graph.edges[h>>1]?.[h%2?'to':'from']
  const vertices=new Set(),edges=new Set()
  let sense=0
  for (const [j,h] of path.entries()) {
    const i=h>>1,v=vertex(h)
    if (!Number.isSafeInteger(v) || v<0 || v>=n || vertices.has(v) || edges.has(i) ||
      vertex(h^1)!==vertex(path[(j+1)%n])) return null
    vertices.add(v)
    edges.add(i)
    const sign=turn(graph,base,i),directed=h%2?-sign:sign
    if (!directed || sense && directed!==sense) return null
    sense=directed
  }
  // Anchor row zero at edge zero in its CCW direction, independently
  // of the walk's starting vertex, traversal sense and storage directions.
  const ccw=sense>0?path:path.slice().reverse().map(h=>h^1)
  const start=ccw.findIndex(h=>(h>>1)===0)
  const placed=place(rows,base.points),points=[],bulges=[]
  for (let j=0;j<n;j++) {
    const h=ccw[(start+j)%n]
    points[vertex(h)]=placed[j]
    bulges[h>>1]=h%2?-rows[j][2]:rows[j][2]
  }
  return {points,bulges}
}

// A rectangle has one side split by two circle crossings. Start with
// their chord, extend both ends and put the other side well outside
// the disk. The exact embedding check chooses the correct half-plane.
function* clipped(lines,ring,model) {
  const neighbors=new Map()
  for (const {from,to} of lines) for (const [a,b] of [[from,to],[to,from]]) {
    if (!neighbors.has(a)) neighbors.set(a,[])
    neighbors.get(a).push(b)
  }
  if (neighbors.size!==6 || [...neighbors.values()].some(n=>n.length!==2)) return
  const cuts=[...neighbors.keys()].filter(i=>ring.has(i))
  if (cuts.length!==2) return
  const [a,b]=cuts,ids=[a,b]
  if (!neighbors.get(a).includes(b)) return
  for (let i=1;i<=4;i++) ids.push(neighbors.get(ids[i]).find(t=>t!==ids[i-1]))
  if (new Set(ids).size!==6 || !neighbors.get(ids[5]).includes(a)) return
  const [x,y]=model[a],[u,v]=model[b]
  // A fixed 32-fold extension can overflow the integer grid on a
  // 48-bit rim. Extend past the diameter instead. If h is the larger
  // chord component, m*h <= ceil(2R)+h. The span in either coordinate
  // stays below (3m+1)h <= 3 ceil(2R)+8R, under 2^52 for this rim.
  const h=Math.max(Math.abs(u-x),Math.abs(v-y))
  const m=ring.size===17?Math.floor(Math.ceil(2772392612640625/8)/h)+1:32
  const dx=(u-x)*m,dy=(v-y)*m
  const [,,c,d,e,f]=ids
  for (const side of [1,-1]) {
    const points=model.slice()
    points[c]=[u+dx,v+dy]
    points[d]=[u+dx-side*dy,v+dy+side*dx]
    points[e]=[x-dx-side*dy,y-dy+side*dx]
    points[f]=[x-dx,y-dy]
    yield points
  }
}

// A second three-arc disk touches at a template vertex. The integer
// outward radius (u,v) has length 16R. With the big disk scaled by 64,
// a rotated 3-4-5 triangle of radius 25/8 gives a radius ratio 25/32.
// Try external, internally nested and enclosing placements.
function* touching(path,ring,model,at,bulges) {
  const shared=path.filter(h=>ring.has(at(h)))
  if (shared.length!==1) return
  const j=path.indexOf(shared[0]),mid=path[(j+1)%3],last=path[(j+2)%3]
  for (const h of path) bulges[h>>1]=(h%2?-1:1)*(h===mid?0.75:0.5)
  const [x,y]=model[at(shared[0])],[cx,cy]=centers16.get(ring.size)
  // The long rim has been phased to place its contact on row zero.
  // Its radius vector in sixteenths has a common factor 25. Cancel
  // it exactly and scale the rim by four. The radius ratios are 1/2
  // and 3/2, and the largest diameter is 12R < 2^51.
  const large=ring.size===17,divisor=large?25:1,scale=large?4:64
  const u=(16*x-cx)/divisor,v=(16*y-cy)/divisor
  if (!Number.isSafeInteger(u) || !Number.isSafeInteger(v)) return
  for (const k of [1,-1,large?-3:-2]) {
    const points=model.map(([a,b])=>[scale*a,scale*b])
    for (const [h,t] of [[mid,3],[last,-3]]) {
      points[at(h)]=[scale*x+k*(4*u+t*v),scale*y+k*(4*v-t*u)]
    }
    yield points
  }
}

// Only called on CCW paths selected in the verified original network.
// Every image is checked again against the original topology and rays.
export function* polygonAttachments(graph,base,turns,paths) {
  const path=paths.find(p=>templates.has(p.length))
  if (!path) return
  const n=path.length,rows=templates.get(n)
  const at=h=>graph.edges[h>>1][h%2?'to':'from']
  const ring=new Set(path.map(at)),model=new Array(graph.points.length)
  const bulges=turns.map(()=>0)
  const other=paths.find(p=>p.length===3)
  const pole=n===17 && other?path.findIndex(h=>other.some(t=>at(t)===at(h))):0
  for (const [i,h] of path.entries()) {
    const [x,y,k]=rows[(i+n-Math.max(0,pole))%n]
    model[at(h)]=[x,y]
    bulges[h>>1]=h%2?-k:k
  }
  const lines=graph.edges.filter((_,i)=>!turns[i])
  let candidates
  if (model.length===n+4 && lines.length===6 && turns.length===n+6)
    candidates=clipped(lines,ring,model)
  if (model.length===n+2 && !lines.length && turns.length===n+3 && paths.length===2) {
    if (other) candidates=touching(other,ring,model,at,bulges)
  }
  for (const coords of candidates??[]) {
    if (Array.from(coords).some(p=>!p || !p.every(Number.isSafeInteger)) ||
        bounds(coords).span>2**52) continue
    yield {points:place(coords,base.points),bulges}
  }
}
