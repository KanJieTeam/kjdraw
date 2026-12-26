// Constructive search only. Every proposed image still has to pass the
// complete signed-ray, embedding and drift verifiers. Failure to lay out
// a graph by these templates has no significance for feasibility.
import {openArm} from './algebraic-audit-sweep-arm.mjs'
import {ringTemplate} from './algebraic-audit-sweep-polygon.mjs'
import {pairedRings} from './algebraic-audit-sweep-rings.mjs'
import {cornerShapes} from './algebraic-audit-sweep-corner.mjs'
import {constrain} from './algebraic-audit-sweep-cross.mjs'
import {linkedIsland} from './algebraic-audit-sweep-island.mjs'
import {pendants,plantPendant} from './algebraic-audit-sweep-bridge.mjs'
import {spokeImages} from './algebraic-audit-sweep-spokes.mjs'
import {transversalImages} from './algebraic-audit-sweep-transversal.mjs'
import {auxiliaryImages} from './algebraic-audit-sweep-auxiliary.mjs'
import {solveClosure} from './algebraic-audit-sweep-closure.mjs'
import {binary} from './algebraic-audit-geometry.mjs'

function structure({edges,points,walks,faces},turns,omit=new Set(),order=0) {
  const at=h=>edges[h>>1][h%2?'to':'from']
  const sign=h=>Math.sign(turns[h>>1])*(h%2?-1:1)
  const fans=points.map(()=>[]),ccw=[],host=[]
  for (const walk of walks) for (const [j,h] of walk.entries()) {
    fans[at(h)].push(h)
    // The outgoing ray following an arrival in a left face walk is
    // immediately clockwise from the twin of the arriving half-edge.
    ccw[walk[(j+1)%walk.length]]=h^1
  }
  for (const face of faces) for (const i of face.holes)
    host[at(walks[i][0])]=walks[face.shell]
  // Walks give the rotation ccw. Enumerate attachments separately,
  // using ranks of exact endpoints, so this never reorders a face.
  if (order) for (const fan of fans)
    fan.sort((a,b)=>order*(at(a^1)-at(b^1) || sign(a)-sign(b)))

  // Peel off pendant trees. A residual component is a ring, possibly
  // with additional paths joining pairs of its vertices.
  const degree=fans.map(f=>f.filter(h=>!omit.has(h>>1)).length),queue=[],removed=new Set(omit)
  degree.forEach((d,v)=>{if (d===1) queue.push(v)})
  for (const v of queue) for (const h of fans[v]) {
    if (removed.has(h>>1)) continue
    removed.add(h>>1)
    degree[v]--
    if (--degree[at(h^1)]===1) queue.push(at(h^1))
  }
  const core=fans.map(f=>f.filter(h=>!removed.has(h>>1)))
  const seen=new Set(),components=[]
  for (const v of points.keys()) {
    if (seen.has(v)) continue
    const vertices=new Set([v])
    let inside
    for (const p of vertices) {
      seen.add(p)
      inside ??= host[p]
      for (const h of fans[p]) vertices.add(at(h^1))
    }
    components.push({vertices,inside})
  }
  return {at,sign,fans,ccw,core,components,order}
}

// Trace smooth connections first, even through a transverse crossing.
// Once their intermediate vertices are fixed, shorter side paths may
// terminate there. A remaining two-edge corner gets a separate pivot.
function connections(data,used,ring,labels) {
  const {at,core,sign}=data,placed=new Set(ring),links=[]
  function trace(h,corners) {
    const chain=[]
    let cut=0
    while (!used.has(h>>1) && chain.length-cut<3) {
      chain.push(h)
      const v=at(h^1)
      if (placed.has(v)) return v===at(chain[0])?null:{chain,corner:cut}
      const out=core[v].filter(j=>labels[j]===-labels[h^1] && sign(j)===sign(h))
      if (out.length===1) h=out[0]
      else if (corners && !cut && core[v].length===2) {
        const next=core[v].find(j=>j!==(h^1))
        if (Math.abs(labels[next])===Math.abs(labels[h^1])) break
        cut=chain.length
        h=next
      } else break
    }
    return null
  }
  for (const corners of [false,true]) {
    for (const start of placed) for (const h of core[start]) {
      if (used.has(h>>1)) continue
      const link=trace(h,corners)
      if (!link) continue
      const {chain,corner}=link
      for (const t of chain) {
        used.add(t>>1)
        placed.add(at(t^1))
      }
      links.push({chain,corner})
    }
  }
  return links
}

function plan(graph,turns,labels,path,second,lenses=new Map(),order=0,pendant=null,flex=false) {
  const rows=ringTemplate(path.length)
  if (!rows) return null
  const omit=new Set([...lenses.values()].map(({other})=>other))
  if (pendant) for (const i of pendant.prune) omit.add(i)
  const data=structure(graph,turns,omit,order)
  const {at,core,fans,components,sign}=data
  const ring=new Set(path.map(at)),used=new Set(path.map(h=>h>>1)),islands=[]
  if (second) {
    if (!second.some(h=>ring.has(at(h)))) return null
    for (const h of second) {
      if (used.has(h>>1)) return null
      used.add(h>>1)
      ring.add(at(h))
    }
  }
  const links=flex?[]:connections(data,used,ring,labels)
  for (const {vertices,inside} of components) {
    const active=[...vertices].filter(v=>core[v].length)
    if (vertices.has(at(path[0]))) {
      if (!flex && active.some(v=>core[v].some(h=>!used.has(h>>1)))) return null
      continue
    }
    if (!active.length) {
      // Start near the middle of an isolated strand.
      const root=[...vertices].sort((a,b)=>fans[b].length-fans[a].length)[0]
      islands.push({inside,root})
      continue
    }
    const linked=linkedIsland(data,labels,active)
    if (linked) {
      islands.push({inside,...linked})
      continue
    }
    const template=ringTemplate(active.length)
    if (!template || active.some(v=>core[v].length!==2)) return null
    if (active.length===2) {
      const [a,b]=core[active[0]]
      const smooth=labels[a]===-labels[b]
      const walk=[a,b^1]
      for (const [i,h] of walk.entries()) template[i][2]=sign(h)*(smooth?1:0.25)
      islands.push({inside,walk,template})
      continue
    }
    // In a circular segment the two positive turns meet smoothly at
    // the pole. Replace the third arc by its chord. This leaves both
    // directions of that chord available for straight extensions.
    if (active.length===3) {
      const line=active.flatMap(v=>core[v]).find(h=>!sign(h))
      if (line!==undefined) {
        const chord=sign(core[at(line)].find(h=>h!==line))<0?line:line^1
        const before=core[at(chord)].find(h=>h!==chord)^1
        const after=core[at(chord^1)].find(h=>h!==(chord^1))
        if (sign(before)!==1 || sign(after)!==1 || labels[before]!==-labels[after^1])
          return null
        islands.push({inside,walk:[before,chord,after],template:[[0,0,0.5],[3,4,0],[-3,4,0.5]]})
        continue
      }
    }
    const walk=[]
    let v=active[0]
    do {
      const h=core[v].find(j=>sign(j)>0)
      if (h===undefined || used.has(h>>1)) return null
      walk.push(h)
      used.add(h>>1)
      v=at(h^1)
    } while (v!==active[0])
    if (walk.length!==active.length) return null
    islands.push({inside,walk,template})
  }
  return {...data,rows,path,links,islands,labels,omit,lenses,pendant,flex}
}

// A simultaneous layout supplies all non-pendant edges at once.
export function* closureImages(graph,base,turns,labels,paths,modes=['compact','regular','wide','weighted']) {
  if (graph.edges.length>64) return
  // The shortest ring may be a disconnected island. Try the largest
  // as root if the remaining components cannot be planted around it.
  let data=plan(graph,turns,labels,paths[0],null,undefined,1,null,true)
  if (!data && paths.length>1) {
    paths=paths.toReversed()
    data=plan(graph,turns,labels,paths[0],null,undefined,1,null,true)
  }
  if (!data) return
  data.compact=true
  for (const mode of modes) for (const narrow of mode==='wide'?[false,true]:[false]) {
    data.narrow=narrow
    data.recenter=mode==='compact' || narrow
    for (const image of solveClosure(graph,data,paths,base,mode)) {
      const scale=power(Math.max(...image.points.flat().map(Math.abs)))
      const sizes=narrow?[512]:mode==='wide' || mode==='weighted'?[64,512]:[64]
      for (const shrink of sizes) for (const slender of [true,false]) {
        const copy={points:image.points.slice(),bulges:image.bulges.slice()}
        if (!populate({...data,slender},copy,scale,shrink)) continue
        // Include a small untranslated image in the drift comparison
        // even when a single translated grid cannot cover all tails.
        copy.points=copy.points.map(p=>p.map(x=>x/scale))
        yield copy
      }
    }
  }
}

const size=([x,y])=>Math.max(Math.abs(x),Math.abs(y))
const minus=([x,y],[u,v])=>[x-u,y-v]
const power=t=>2**Math.floor(Math.log2(t))

// Normalize to a power-of-two scale. Integer bearings and offsets of
// different templates need not use the same grid.
function circle(image,{at},walk,rows,offset,scale,shift=0) {
  const s=scale/power(Math.max(...rows.map(size)))
  for (const [j,h] of walk.entries()) {
    const [x,y,b]=rows[(j+shift)%walk.length]
    image.points[at(h)]=[offset[0]+s*x,offset[1]+s*y]
    image.bulges[h>>1]=(h%2?-b:b) || 0
  }
}

// Reduce the tangent to a primitive integer vector before extending
// its opposite arm. Carrying an arbitrary length into the next product
// would waste significand bits even for two identical minor arcs.
function ray({at},{points,bulges},h) {
  const ends=[...points[at(h^1)],...points[at(h)]].map(binary)
  const base=Math.min(...ends.map(t=>t[1]))
  const [X,Y,A,B]=ends.map(([m,e])=>m<<BigInt(e-base))
  const [n,e]=binary((h%2?-1:1)*bulges[h>>1])
  const p=n<<BigInt(Math.max(0,e)),q=1n<<BigInt(Math.max(0,-e))
  const x=X-A,y=Y-B,c=q*q-p*p,t=2n*p*q
  const u=c*x+t*y,v=c*y-t*x
  let a=u<0n?-u:u,b=v<0n?-v:v
  while (b) [a,b]=[b,a%b]
  return a?[Number(u/a),Number(v/a)]:[0,0]
}

function inside(data,chain) {
  const {at,path,ccw}=data
  const v=at(chain[0]),i=path.findIndex(h=>at(h)===v)
  if (i<0) return true
  const last=path.at(i-1)^1
  for (let j=ccw[path[i]];j!==last;j=ccw[j]) if (j===chain[0]) return true
  return false
}

// Insert up to three equal sweeps across a chord. Consecutive chord
// vectors rotate by (q+ip)^4/(q²+p²)^2. For two spans the intermediate
// offset from the midpoint is -pq/(q²-p²) times the left chord normal.
// For three spans their relative vectors are [a-ib,c,a+ib], where
// a+ib=(q+ip)^4 and c=(q²+p²)^2. Scale the entire disk to clear the
// odd part of the denominator before placing the ring vertices.
function join(data,{chain,corner},variant) {
  const n=chain.length,sign=data.sign(chain[0])
  const outside=!inside(data,chain)
  if (corner && n>2) {
    const options=Array.from(cornerShapes(chain.map(data.sign),!outside,corner))
    if (!options.length) return null
    const {points:shape,bulges:ks}=options[variant%options.length]
    const D=shape.at(-1)[0]
    if (!Number.isSafeInteger(D) || D<=0) return null
    let denominator=D
    while (denominator%2===0) denominator/=2
    return {denominator,insert({points,bulges}) {
      const [x,y]=points[data.at(chain[0])],[u,v]=points[data.at(chain.at(-1)^1)]
      const dx=(u-x)/D,dy=(v-y)/D
      for (const [i,t] of chain.entries()) {
        const [a,b]=shape[i]
        if (i) points[data.at(t)]=[x+a*dx-b*dy,y+b*dx+a*dy]
        bulges[t>>1]=(t%2?-ks[i]:ks[i]) || 0
      }
    }}
  }
  if (corner) {
    const [h,j]=chain
    const offset=[1,-1,0.5,-0.5][variant%4]*(outside?2:0.25)
    return {denominator:1,insert({points,bulges}) {
      const [x,y]=points[data.at(h)],[u,v]=points[data.at(j^1)]
      points[data.at(j)]=[(x+u)/2-offset*(v-y),(y+v)/2+offset*(u-x)]
      for (const t of chain) bulges[t>>1]=(t%2?-1:1)*data.sign(t)/32 || 0
    }}
  }
  variant%=3
  const [p,q]=!sign?[0,1]:!outside?[sign,[8,16,4][variant]]:
    n===1?[sign*[8,16,4][variant],1]:n===2?[3*sign,4]:[sign,2]
  const x=q*q-p*p,y=2*p*q,a=x*x-y*y,b=2*x*y,c=x*x+y*y
  const denominator=n===1?1:n===2?x:2*a+c
  return {denominator,insert({points,bulges}) {
    for (const h of chain) bulges[h>>1]=(h%2?-p:p)/q || 0
    if (n===1) return
    const u=data.at(chain[0]),v=data.at(chain.at(-1)^1)
    const [X,Y]=points[u],[U,V]=points[v]
    const dx=(U-X)/denominator,dy=(V-Y)/denominator
    const r=n===2?x/2:a,t=n===2?p*q:b
    points[data.at(chain[1])]=[X+r*dx+t*dy,Y+r*dy-t*dx]
    if (n===3) points[data.at(chain[2])]=[U-r*dx+t*dy,V-r*dy-t*dx]
  }}
}

export function* forestImages(graph,turns,labels,path,order=0) {
  if (graph.edges.length>160) return
  yield* singleImages(graph,plan(graph,turns,labels,path,null,undefined,order))

  // A pendant two-edge face has a shared chord. Temporarily omit the
  // second edge when tracing the tree, but restore its own signed turn
  // before growing any branch through the new endpoint. Different
  // magnitudes can reverse which of the two arcs lies on the left.
  const skeleton=structure(graph,turns,undefined,order)
  for (const pendant of pendants(skeleton,labels,path)) {
    const data=plan(graph,turns,labels,path,null,undefined,order,pendant)
    if (data) yield* singleImages(graph,{...data,compact:true})
  }
  const {core,at}=skeleton
  const pairs=[]
  for (const [v,f] of core.entries()) if (f.length===2) {
    const [h,j]=f,u=at(h^1)
    if (u!==at(j^1) || core[u].length<3) continue
    const mates=t=>core[u].some(a=>a!==(h^1) && a!==(j^1) && labels[a]===-labels[t^1])
    const smooth=labels[h]===-labels[j] && labels[h^1]===-labels[j^1]
    const order=mates(h) || !mates(j)?[h,j]:[j,h]
    pairs.push({order,smooth})
  }
  if (!pairs.length || pairs.length>3) return
  for (const flip of [0,1]) for (const ratio of [2,0.5,0]) {
    const lenses=new Map(pairs.map(({order,smooth})=>
      [order[flip]>>1,{smooth,other:order[flip^1]>>1,ratio}]))
    yield* singleImages(graph,plan(graph,turns,labels,path,null,lenses,order))
  }
}

function* singleImages(graph,data) {
  if (!data || data.links.length>4) return
  yield* drawSingle(graph,data)
  if (data.links.some(l=>l.corner) || data.islands.some(t=>t.connector!==undefined))
    yield* drawSingle(graph,{...data,compact:true})
  for (const images of [spokeImages(graph,data),auxiliaryImages(graph,data)]) {
    for (const image of images) {
      const scale=power(Math.max(...image.points.flat().map(Math.abs)))
      if (populate({...data,compact:true},image,scale,64)) yield image
    }
  }
}

function* drawSingle(graph,data) {
  const {path}=data
  const variants=data.links.some(l=>l.corner && l.chain.length>2)?12:
    data.links.some(l=>l.corner)?data.compact?8:4:data.links.length?3:1
  for (let variant=0;variant<variants;variant++) {
    const links=data.links.map(t=>join(data,t,variant))
    if (links.includes(null)) continue
    const scale=links.reduce((s,link)=>s*link.denominator,1)
    if (scale>2**26) continue
    for (const shrink of [64,256]) for (let shift=0;shift<path.length;shift++) {
      const points=new Array(graph.points.length),bulges=new Array(graph.edges.length)
      const image={points,bulges}
      circle(image,data,path,data.rows,[0,0],scale,shift)
      for (const link of links) link.insert(image)
      for (const link of data.links) if (link.corner) constrain(data,image,link,variant,ray)
      if (populate(data,image,scale,shrink)) yield image
    }
  }
}

// A paired template fixes all shared vertices. An extra chord may
// terminate on either ring. As in the single-ring construction, clear
// interpolation denominators on both rings before inserting the chord.
export function* pairedImages(graph,turns,labels,paths,order=0) {
  if (graph.edges.length>160 || paths.length<2) return
  const [path,...others]=paths
  for (const second of others.slice(0,4)) {
    const data=plan(graph,turns,labels,path,second,undefined,order)
    if (!data || data.links.length>4) continue
    const variants=data.links.some(t=>t.corner)?4:data.links.some(t=>turns[t.chain[0]>>1])?3:1
    for (const {points,bulges} of pairedRings(graph,path,second)) {
      for (let v=0;v<variants;v++) {
        const links=data.links.map(t=>join(data,t,v))
        if (links.includes(null)) continue
        const scale=links.reduce((s,link)=>s*link.denominator,1)
        if (scale>2**26) continue
        for (const shrink of [128,1024]) {
          const image={points:points.map(p=>p.map(x=>x*scale)),bulges:bulges.slice()}
          for (const link of links) link.insert(image)
          for (const link of data.links) if (link.corner) constrain(data,image,link,v,ray)
          if (populate(data,image,scale,shrink)) yield image
        }
      }
    }
    for (const image of transversalImages(graph,data,second)) {
      const scale=power(Math.max(...image.points.flat().map(Math.abs)))
      if (populate(data,image,scale,64)) yield image
    }
  }
}

function bearing(data,image,h) {
  const {at,fans,labels,ccw}=data
  const fan=fans[at(h)],known=new Map()
  for (const j of fan) if (image.bulges[j>>1]!==undefined) {
    const d=ray(data,image,j)
    known.set(labels[j],d)
    known.set(-labels[j],[-d[0],-d[1]])
  }
  // Respect collinearity exactly by copying the existing direction.
  if (known.has(labels[h])) return known.get(labels[h])
  if (!known.size) return [1,0]
  // A new transverse branch can use any direction in the appropriate
  // sector. Trigonometry chooses a small integer guess, not a predicate.
  let prev,next
  for (let j=ccw[h];j!==h;j=ccw[j]) if (known.has(labels[j])) {
    prev=known.get(labels[j])
    next??=prev
  }
  const lo=Math.atan2(prev[1],prev[0]),hi=Math.atan2(next[1],next[0])
  // A single incident direction leaves a full turn free. Its bisector
  // would spuriously create an opposite pair at a T-junction.
  const angle=prev===next?lo+(known.has(labels[ccw[h]])?-1:1)*Math.PI/2:
    (lo+hi)/2+(hi<=lo?Math.PI:0)
  return [Math.round(4*Math.cos(angle)),Math.round(4*Math.sin(angle))]
}

// Extend through simple joins and through the opposite ray of a
// crossing. Cross branches are planted later at a smaller scale.
function branch(data,image,h,reach,pending) {
  if (h===data.pendant?.h) return plantPendant(data,image,reach,pending,bearing(data,image,h))
  const {at,sign,fans,labels}=data
  const {points,bulges}=image
  const chain=[],k=sign(h)
  let j=h
  do {
    chain.push(j)
    const v=at(j^1)
    if (points[v]) return false
    const options=fans[v].filter(t=>!data.omit.has(t>>1) && labels[t]===-labels[j^1] && sign(t)===k)
    if (options.length!==1) break
    j=options[0]
  } while (chain.length<=6)
  // Long arms need two grids. Stop after five turns so that the
  // outgoing primitive tangent can still rotate a three-edge tail
  // without overflowing the significand. Center that join at zero.
  const split=chain.length>6
  const tail=split?chain[5]:null
  if (split) chain.length=5
  let arm=openArm(chain.map(sign),[1,0])
  if (chain.length===1 && data.lenses.get(h>>1)?.smooth)
    arm={points:[[0,0],[0,sign(h)]],bulges:[sign(h)]}
  else if (chain.length===1 && k && data.slender)
    arm={points:[[0,0],[255,32*k]],bulges:[k/16]}
  else if (chain.length===1 && k && data.compact)
    arm={points:[[0,0],[3,4*k]],bulges:[k/2]}
  else if (chain.length===2 && k && data.narrow)
    // A short second chord keeps the pair within a smaller sector.
    // (8+i)^2 (256+33i) is a positive multiple of 48+19i,
    // whose square is 1943+1824i.
    arm={points:[[0,0],[32256,8192*k],[34199,10016*k]],bulges:[k/8,33*k/256]}
  else if (chain.length===2 && k && (data.pendant || data.flex))
    // Tangent frames 1, 4+i and 15+4i give successive chord vectors
    // 256(4+i)^2 and ((4+i)(15+4i))^2, spanning only 13 grid bits.
    arm={points:[[0,0],[3840,2048*k],[6015,5520*k]],bulges:[k/4,k/64]}
  else if (chain.length===1 && k && data.lenses.size)
    arm={points:[[0,0],[15,8*k]],bulges:[k/4]}
  if (!arm) return false
  const [a,b]=bearing(data,image,h),[x,y]=points[at(h)]
  if ((!a && !b) || !Number.isFinite(a+b)) return false
  const s=power(reach/(size([a,b])*Math.max(...arm.points.map(size))))
  for (const [i,t] of chain.entries()) {
    const v=at(t^1),[u,w]=arm.points[i+1]
    points[v]=[x+s*(a*u-b*w),y+s*(a*w+b*u)]
    if (!points[v].every(Number.isFinite) || !size(minus(points[v],points[at(t)]))) return false
    bulges[t>>1]=(t%2?-1:1)*arm.bulges[i] || 0
    const lens=data.lenses.get(t>>1)
    if (lens) {
      const mag=Math.abs(bulges[t>>1]) || 0.125
      bulges[lens.other]=sign(2*lens.other)*(lens.smooth?1:lens.ratio?mag*lens.ratio:0.5) || 0
    }
    pending.push([v,size(minus(points[v],points[at(t)]))/16])
  }
  if (split) {
    const origin=points[at(tail)]
    points.forEach((p,i)=>{ points[i]=minus(p,origin) })
    return branch(data,image,tail,pending.at(-1)[1],pending)
  }
  return true
}

// Pick a small slot to the left of a known shell edge. At the circular
// midpoint the forward tangent is parallel to the chord, also for a
// major arc. This is a placement guess only. The face verifier checks
// ownership against all other arcs and the final pendant trees.
function slot(data,{points,bulges},walk,count,index,shrink) {
  const {at}=data
  let edge,length=0
  for (const h of walk) if (bulges[h>>1]!==undefined) {
    const t=size(minus(points[at(h^1)],points[at(h)]))
    if (t>length || data.order && t===length && t>0 && data.order*(at(h)-at(edge))<0) {
      length=t
      edge=h
    }
  }
  if (!length) return null
  const [x,y]=points[at(edge)],[u,v]=points[at(edge^1)]
  const dx=u-x,dy=v-y,k=bulges[edge>>1]*(edge%2?-1:1)
  const step=4/shrink,r=power(length*step/(16*count))
  const shift=(index-count/2)*8*r/length
  const center=[(x+u)/2+(k/2-step)*dy+shift*dx,(y+v)/2-(k/2-step)*dx+shift*dy]
  return {offset:center.map(x=>Math.round(x*16/r)*r/16),radius:r}
}

function populate(data,image,scale,shrink) {
  const {points,bulges}=image
  const {fans,islands}=data
  const pending=[]
  points.forEach((p,v)=>pending.push([v,scale/shrink]))
  let outside=0
  const placed=new Map()
  for (const part of islands) {
    const {inside}=part
    const index=placed.get(inside)??0
    const location=inside?slot(data,image,inside,islands.filter(p=>p.inside===inside).length,index,shrink):
      {offset:[(32+(++outside))*scale,0],radius:scale/8}
    if (!location) return false
    placed.set(inside,index+1)
    const {offset,radius}=location
    if (part.walk) {
      circle(image,data,part.walk,part.template,offset,radius)
      if (part.connector!==undefined) bulges[part.connector]=data.sign(2*part.connector)/8 || 0
      for (const h of part.walk) pending.push([data.at(h),radius/shrink])
    } else {
      points[part.root]=offset
      pending.push([part.root,radius])
    }
  }
  for (const [v,reach] of pending) for (const h of fans[v]) {
    if (!data.omit.has(h>>1) && bulges[h>>1]===undefined && !branch(data,image,h,reach,pending))
      return false
  }
  const taken=new Set()
  for (const p of points) {
    if (!p || !p.every(Number.isFinite) || taken.has(p.join())) return false
    taken.add(p.join())
  }
  return !bulges.includes(undefined)
}
