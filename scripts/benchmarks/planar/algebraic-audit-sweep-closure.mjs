// A proposal generator for simultaneous closure across transverse arcs.
// Every direction is integral. Floating angles and nearest vertex distances
// only rank guesses. The independent verifier still checks every signed
// tangent, intersection, face and displacement on the final binary64 image.
import {chordLengths} from './algebraic-audit-sweep-lengths.mjs'
import {bearingPlans} from './algebraic-audit-sweep-bearings.mjs'
import {longBearingPlans} from './algebraic-audit-sweep-long-bearings.mjs'
import {ringTemplate} from './algebraic-audit-sweep-polygon.mjs'

const minus=([x,y],[a,b])=>[x-a,y-b]
const neg=([x,y])=>[-x,-y]
const conjugate=([x,y])=>[x,-y]
const norm=([x,y])=>Math.hypot(x,y)
const angle=([x,y])=>Math.atan2(y,x)
const wrap=t=>Math.atan2(Math.sin(t),Math.cos(t))
const rotate=(a,i)=>a.slice(i).concat(a.slice(0,i))
function primitive([x,y]) {
  let a=Math.abs(x),b=Math.abs(y)
  while (b) [a,b]=[b,a%b]
  return [x/a,y/a]
}

// A common factor can be large even when the reduced direction fits.
// Reduce the exact product before converting back to integer coordinates.
function product(u,v) {
  const [x,y]=u.map(BigInt),[a,b]=v.map(BigInt)
  const re=x*a-y*b,im=x*b+y*a
  let p=re<0n?-re:re,q=im<0n?-im:im
  while (q) [p,q]=[q,p%q]
  const answer=[Number(re/p),Number(im/p)]
  return answer.every(Number.isSafeInteger)?answer:null
}

function runs(data,paths) {
  const {core,components,labels,at,sign}=data
  const {vertices}=components.find(c=>c.vertices.has(at(paths[0][0])))
  const rings=paths.filter(p=>vertices.has(at(p[0])))
  const used=new Set(rings.flat().map(h=>h>>1))
  if (used.size!==rings.flat().length) return null
  const free=[...vertices].flatMap(v=>core[v]).filter(h=>!used.has(h>>1))
  const next=[]
  for (const h of free) {
    const out=core[at(h^1)].filter(t=>!used.has(t>>1) &&
      labels[t]===-labels[h^1] && sign(t)===sign(h))
    if (out.length===1) next[h]=out[0]
  }
  // Rank both ends by their exact original vertex ranks. Trace through
  // crossings along the smooth continuation, even at a high degree fan.
  free.sort((a,b)=>Number(next[a^1]!==undefined)-Number(next[b^1]!==undefined) ||
    at(a)-at(b) || at(a^1)-at(b^1) || sign(a)-sign(b))
  const chains=[]
  for (const start of free) {
    if (used.has(start>>1)) continue
    const chain=[]
    for (let h=start;h!==undefined && !used.has(h>>1);h=next[h]) {
      used.add(h>>1)
      chain.push(h)
    }
    chains.push(chain)
  }
  return {rings,chains}
}

function* rim(n) {
  const rows=ringTemplate(n)
  if (!rows) return
  const chords=rows.map((p,i)=>primitive(minus(rows[(i+1)%n],p)))
  const bulges=rows.map(p=>p[2])
  for (const flip of [false,true]) {
    if (flip) {
      chords.reverse()
      bulges.reverse()
      // Earlier rotations still refer to each original chord.
      for (const [i,[x,y]] of chords.entries()) chords[i]=[-x,y]
    }
    for (let j=0;j<n;j++) yield {chords:rotate(chords,j),bulges:rotate(bulges,j),flip}
  }
}

function* open(n,k) {
  if (!k) {
    yield {chords:Array(n).fill([1,0]),bulges:Array(n).fill(0)}
    return
  }
  const plans=n>8?longBearingPlans(n):bearingPlans(n)
  for (const {chords,bulges} of plans)
    yield k>0?{chords,bulges}:{chords:chords.map(conjugate),bulges:bulges.map(b=>-b)}
}

function rank(plans,path,base,delta,compact) {
  const lengths=path.map(h=>norm(delta(h)))
  const sweep=path.map(h=>4*Math.atan(Math.abs(base.bulges[h>>1])))
  const order=[]
  for (const {chords,bulges,flip} of plans) {
    const differences=chords.map((d,j)=>angle(d)-angle(delta(path[j])))
    const avg=f=>differences.reduce((s,t,i)=>s+lengths[i]*f(t),0)
    const phi=Math.atan2(avg(Math.sin),avg(Math.cos))
    let loss=0
    for (let j=0;j<path.length;j++)
      loss+=wrap(differences[j]-phi)**2+(4*Math.atan(Math.abs(bulges[j]))-sweep[j])**2/4
    if (compact) loss+=.6*Math.max(0,Math.log2(Math.max(...chords.flat().map(Math.abs)))-12)
    order.push({path,chords,bulges,phi,loss,flip})
  }
  return order.sort((a,b)=>a.loss-b.loss)
}

// Align a shared chord or a tangent, if one is already fixed. The
// half-turn for a dyadic bulge p/q has direction (q+ip)^2.
function tangent(d,b) {
  let p=b,q=1
  while (!Number.isInteger(p)) { p*=2; q*=2 }
  return product(d,[q*q-p*p,-2*p*q])
}

function orient(data,plans,unit,adjust) {
  const {at,labels}=data
  const chords=new Map(),rays=new Map(),steps=[],directions=[],bulges=[]
  const ends=h=>at(h)+','+at(h^1)
  const key=h=>at(h)+','+labels[h]
  const pending=plans.slice()
  while (pending.length) {
    let frame,index=0
    search: for (const [i,p] of pending.entries()) for (const [j,h] of p.path.entries()) {
      const d=p.chords[j],b=p.bulges[j]
      for (const t of [h,h^1]) {
        const v=t===h?d:neg(d)
        if (chords.has(ends(t))) frame=product(chords.get(ends(t)),conjugate(v))
        else if (rays.has(key(t))) {
          const ray=tangent(v,t===h?b:-b)
          if (!ray) return null
          frame=product(rays.get(key(t)),conjugate(ray))
        } else continue
        if (!frame) return null
        index=i
        break search
      }
    }
    const [p]=pending.splice(index,1)
    if (!frame) {
      const a=plans[0].phi-p.phi+(steps.length?adjust():0)
      frame=[Math.round(unit*Math.cos(a)),Math.round(unit*Math.sin(a))]
    }
    // Use the metric alignment on an ordinary rim and explore extra
    // angular perturbations after reflecting the template. In particular,
    // adding ordinary candidates leaves the mirrored trials reproducible.
    if (p.flip===false) adjust=()=>0
    frame=primitive(frame)
    for (const [j,h] of p.path.entries()) {
      const d=product(frame,p.chords[j]),b=p.bulges[j]
      if (!d) return null
      steps.push(h)
      directions.push(d)
      bulges[h>>1]=(h%2?-b:b) || 0
      for (const t of [h,h^1]) {
        const v=t===h?d:neg(d),r=tangent(v,t===h?b:-b)
        if (!r) return null
        const known=chords.get(ends(t)),prior=rays.get(key(t))
        if (known && norm(minus(known,v)) || prior && norm(minus(prior,r))) return null
        chords.set(ends(t),v)
        rays.set(key(t),r)
        rays.set(at(t)+','+(-labels[t]),neg(r))
      }
    }
  }
  return {steps,directions,bulges}
}

function closesFans({ccw,core},layout) {
  const {steps,directions,bulges}=layout
  const rays=[]
  for (const [i,h] of steps.entries()) {
    const a=angle(directions[i]),b=2*Math.atan((h%2?-1:1)*bulges[h>>1])
    rays[h]=a-b
    rays[h^1]=a+Math.PI+b
  }
  for (const fan of core) {
    const h=fan[0]
    if (fan.length<3 || rays[h]===undefined) continue
    let sum=0,last=h
    for (let j=ccw[h];;j=ccw[j]) {
      if (rays[j]===undefined) continue
      let d=wrap(rays[j]-rays[last])
      if (d< -1e-9) d+=2*Math.PI
      sum+=d
      last=j
      if (j===h) break
    }
    if (sum>3*Math.PI) return false
  }
  return true
}

function integrate(graph,data,layout,lengths) {
  const {at}=data,{steps,directions,bulges}=layout
  const points=new Array(graph.points.length),offsets=[]
  for (const [i,h] of steps.entries()) {
    offsets[h]=directions[i].map(x=>BigInt(x)*lengths[i])
    offsets[h^1]=neg(offsets[h])
  }
  const todo=new Set([at(steps[0])])
  points[at(steps[0])]=[0n,0n]
  for (const v of todo) for (const h of data.core[v]) {
    const u=at(h^1)
    if (!offsets[h]) return null
    const p=points[v].map((x,i)=>x+offsets[h][i])
    if (todo.has(u)) {
      if (p.some((x,i)=>x!==points[u][i])) return null
    } else {
      todo.add(u)
      points[u]=p
    }
  }
  if (steps.some(h=>!points[at(h)])) return null
  let center=[0,1].map(i=>{
    let lo=0n,hi=0n
    for (const v of todo) {
      const x=points[v][i]
      if (x<lo) lo=x
      if (x>hi) hi=x
    }
    return (lo+hi)/2n
  })
  // A long pendant tree may need a finer grid than its host. Start
  // its first chord at zero so no low bits disappear in translation.
  if (data.recenter) {
    let depth=data.narrow?1:2
    for (const v of todo) {
      const queue=[[v,-1,0]]
      for (const [a,parent,d] of queue) {
        if (d>depth) { depth=d; center=points[v] }
        for (const h of data.fans[a]) {
          const b=at(h^1)
          if (b!==parent && !data.core[b].length) queue.push([b,a,d+1])
        }
      }
    }
  }
  for (const v of todo) {
    points[v]=points[v].map((x,i)=>Number(x-center[i]))
    if (!points[v].every(Number.isSafeInteger)) return null
  }
  return {points,bulges}
}

export function* solveClosure(graph,data,paths,base,mode) {
  const strands=runs(data,paths)
  if (!strands) return
  const compact=mode!=='regular',wide=mode==='wide',weighted=mode==='weighted'
  const {at,sign}=data,{rings,chains}=strands
  if (rings.length+chains.length<2) return
  const delta=h=>minus(base.points[at(h^1)],base.points[at(h)])
  const book=[...rings.map(p=>rank(rim(p.length),p,base,delta,compact)),
    ...chains.map(p=>rank(open(p.length,sign(p[0])),p,base,delta,compact))]
  if (book.some(b=>!b.length)) return
  let state=1
  const random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32)
  // The wider angular search spends fewer bits on the global rotation.
  // Small integer multipliers can leave more room for shared chord lengths.
  const attempts=weighted?2304:wide?512:compact?128:rings.some(p=>p.length>13)?192:1024
  const units=weighted?[2,3,4,8]:wide?[1,2,3,5]:[8,16,4,32]
  const range=weighted?1.2:wide?1.6:0.8
  let feasible=false
  for (let i=0;i<attempts;i++) {
    if (weighted && i===512 && !feasible) return
    const plans=book.map((b,j)=>{
      if (i<16) return b[j?0:i%b.length]
      const limit=weighted?(j?10:b.length):wide?(j?12:b.length):(j?6:12)
      return b[Math.floor(random()**2*Math.min(b.length,limit))]
    })
    const layout=orient(data,plans,units[i%4],()=>i<16?0:(random()-.5)*range)
    if (!layout || !closesFans(data,layout)) continue
    const {steps,directions}=layout
    const index=[]
    for (const [j,h] of steps.entries()) {
      index[h]=2*j
      index[h^1]=2*j+1
    }
    const walks=graph.walks.map(w=>w.filter(h=>index[h]!==undefined).map(h=>index[h]))
      .filter(w=>w.length).map(w=>rotate(w,w.indexOf(Math.min(...w))))
      .sort((a,b)=>a.length-b.length || a[0]-b[0])
    // Every edge occurs twice with opposite orientations, so one walk
    // is redundant. Integration independently verifies all incidences.
    walks.pop()
    const target=steps.map(h=>norm(delta(h)))
    let closed=false
    for (const lengths of chordLengths(directions,walks,target,compact)) {
      const image=integrate(graph,data,layout,lengths)
      if (image) {
        feasible=true
        closed=true
        yield image
      }
    }
    // A straight crossing can be on the wrong side of a free arc even
    // though every walk closes. Shorten the target spans adjoining a
    // degree-two vertex, retaining the very same tangent constraints.
    if (weighted && closed) {
      const shorter=steps.map((h,j)=>data.core[at(h)].length===2 ||
        data.core[at(h^1)].length===2?target[j]/2:target[j])
      for (const lengths of chordLengths(directions,walks,shorter,compact)) {
        const image=integrate(graph,data,layout,lengths)
        if (image) yield image
      }
    }
  }
}
