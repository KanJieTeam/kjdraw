// Construct candidates near a refused nearest projection. This search
// may stop early. Only an independently rechecked image or obstruction
// constitutes evidence. Exhausting the search makes no negative claim.
import {axis,binary,point,surd} from './algebraic-audit-geometry.mjs'
import {choices,neighbor} from './algebraic-audit-recovery-contact.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {tangentLabels,projectedLabels} from './algebraic-audit-tangent-labels.mjs'

const errors=new Set(['rounded edge overlap','rounded non-vertex contact',
  'invalid left turn','indistinguishable rays','incorrect face ownership',
  'exterior inconsistency','exterior walk misclassified'])

export function failure(error) {
  if (!errors.has(error.message) && !error.message.startsWith('inconclusive:')) throw error
  return error.message
}

const key=p=>p.join('/')
const distinct=points=>new Set(points.map(key)).size===points.length
const lift=p=>point(...['x','y','w','u','v','r'].map(k=>BigInt(p[k])))

// The sign of exact coordinate minus its rounded value. Compare on the
// coarser point's denominator and a common power-of-two scale.
function offset(p,exp,j,value) {
  const [n,e]=binary(value),x=j?p.y:p.x,u=j?p.v:p.u
  const d=BigInt(Math.max(0,exp-e)),b=BigInt(Math.max(0,e-exp))
  return surd((x<<d)-((n*p.w)<<b),u<<d,p.r)
}

// Distribute equal rounded coordinates by exact rank. Prefer the center
// for a singleton. Preserve exact equalities within each coordinate.
function spread(points,exact,axisIndex,bias) {
  const groups=new Map(),output=[]
  for (const [i,p] of points.entries()) {
    const x=p[axisIndex]
    if (!groups.has(x)) groups.set(x,[])
    groups.get(x).push(i)
  }
  for (const [x,ids] of groups) {
    const compare=(i,j)=>axis(exact[i],exact[j],!!axisIndex)
    ids.sort(compare)
    const classes=[]
    for (const i of ids) {
      if (!classes.length || compare(classes.at(-1)[0],i)) classes.push([])
      classes.at(-1).push(i)
    }
    for (const [i,bucket] of classes.entries()) {
      const offset=2*i+1-classes.length
      const step=classes.length===2?[bias<=0?-1:0,bias>=0?1:0][i]:
        (Math.abs(offset)*2>=classes.length-1?Math.sign(offset):0)
      const v=step?neighbor(x,step):x
      for (const id of bucket) output[id]=Number.isFinite(v)?v:x
    }
  }
  return output
}

// Rank the vertices that actually collide, separately on each axis.
// A neighboring home one row away can itself step outwards to leave
// the middle three rows free. Preserve ties in each ordered cluster.
function* clusters(points,exact) {
  const groups=new Map()
  for (const [i,p] of points.entries()) {
    const k=key(p)
    if (!groups.has(k)) groups.set(k,[])
    groups.get(k).push(i)
  }
  const crowded=[...groups.values()].filter(ids=>ids.length>1)
  if (!crowded.length) return
  const ranks=points.map(()=>[0,0])
  for (const ids of crowded) for (const j of [0,1]) {
    const compare=(a,b)=>axis(exact[a],exact[b],!!j)
    const ordered=ids.slice().sort(compare)
    const levels=ordered.filter((id,i)=>!i || compare(id,ordered[i-1]))
    for (const i of ids) {
      const rank=levels.findIndex(id=>!compare(id,i))
      ranks[i][j]=(2*rank+1-levels.length)/Math.max(1,levels.length-1)
    }
  }
  const outward=points.map(()=>[0,0])
  for (const ids of crowded) {
    const [x,y]=points[ids[0]]
    for (const a of [-1,0,1]) for (const b of [-1,0,1]) {
      if (!a && !b) continue
      const k=key([a?neighbor(x,a):x,b?neighbor(y,b):y])
      for (const i of groups.get(k)??[]) {
        outward[i][0]+=a
        outward[i][1]+=b
      }
    }
  }
  for (const threshold of [0.5,0.75,0.25]) for (const expand of [0,1,2]) {
    yield points.map((p,i)=>p.map((x,j)=>{
      const r=ranks[i][j],d=Math.sign(outward[i][j])
      const move=expand===2 && d?d:Math.abs(r)>=threshold?Math.sign(r):expand?d:0
      return move?neighbor(x,move):x
    }))
  }
  if (points.length>64) return
  // An occupied neighbor on one side can make the two axes asymmetric.
  // Partition the negative and positive ranks independently, retaining
  // the center. Generate every threshold on groups with up to five
  // distinct levels, plus a cutoff that keeps a whole side at home.
  const coordinates=[0,1].map(j=>{
    const maps=new Map()
    for (const low of [0.5,0.75,0.25,2]) for (const high of [0.5,0.75,0.25,2]) {
      const steps=ranks.map(r=>r[j]<=-low?-1:r[j]>=high?1:0)
      maps.set(steps.join(),steps)
    }
    return [...maps.values()]
  })
  const home=points.map(p=>groups.get(key(p)).length===1),clustered=crowded.flat()
  for (const xs of coordinates[0]) for (const ys of coordinates[1]) {
    const next=points.map(([x,y],i)=>[xs[i]?neighbor(x,xs[i]):x,ys[i]?neighbor(y,ys[i]):y])
    const used=new Set(clustered.map(i=>key(next[i])))
    if (used.size<clustered.length) continue
    yield next
    for (const mask of [1,2,3]) {
      yield next.map((p,i)=>!home[i] || !used.has(key(p))?p:p.map((x,j)=>{
        const d=Math.sign(outward[i][j])
        return d && (mask & (1<<j))?neighbor(x,d):x
      }))
    }
  }
  // Adjacent dense cells can share a column or a row. Also try ranking
  // on diagonal axes, using the half-cell away from the other group.
  if (crowded.length>1) for (const spin of [1,-1]) for (const side of [-1,1]) {
    yield points.map((p,i)=>home[i]?p:p.map((x,j)=>{
      const d=Math.sign(outward[i][j]) || side
      const r=ranks[i][j]+(j?spin:-spin)*ranks[i][1-j]
      return d*r>0?neighbor(x,d):x
    }))
  }
}

function* alternatives(graph,base,assigned) {
  const {points}=base,exact=graph.points.map(lift)
  const delta=points.map((p,i)=>p.map((x,j)=>offset(exact[i],graph.exponent,j,x)))
  // Move selected coordinates out to the opposite boundary of their
  // enclosing interval. No floating subtraction of two close points.
  for (const [a,b] of [[1,1],[1,0],[0,1],[-1,-1],[1,-1],[-1,1]]) {
    yield points.map((p,i)=>p.map((x,j)=>{
      const step=delta[i][j]*(j?b:a)
      return step?neighbor(x,step):x
    }))
  }
  const ranks=[0,1].map(j=>[0,-1,1].map(bias=>spread(points,exact,j,bias)))
  for (const xs of ranks[0]) for (const ys of ranks[1]) yield xs.map((x,i)=>[x,ys[i]])
  yield* clusters(points,exact)
  yield assigned
}

function* moves(graph,base,candidate,edges,fixed) {
  const {points,bulges}=candidate
  const vertices=new Set()
  for (const i of edges) {
    const {from,to}=graph.edges[i]
    vertices.add(from)
    vertices.add(to)
    for (const k of choices(base.bulges[i])) if (k && k!==bulges[i]) {
      const values=bulges.slice()
      values[i]=k
      yield {points,bulges:values}
    }
  }
  if (fixed) return
  for (const i of vertices) for (const [a,b] of [[-1,0],[1,0],[0,-1],[0,1],
    [-1,-1],[1,1],[-1,1],[1,-1]]) {
    const [u,v]=base.points[i],x=a?neighbor(u,a):u,y=b?neighbor(v,b):v
    if (!Number.isFinite(x) || !Number.isFinite(y) || x===points[i][0] && y===points[i][1]) continue
    const next=points.slice(),other=points.findIndex(p=>p[0]===x && p[1]===y)
    if (other>=0) {
      // A dense group may have no unoccupied slot. A transposition is
      // legal only if the displaced vertex can reach the old location.
      if (points[i].some((z,j)=>{
        const w=base.points[other][j]
        return z!==w && z!==neighbor(w,z>w?1:-1)
      })) continue
      next[other]=points[i]
    }
    next[i]=[x,y]
    yield {points:next,bulges}
  }
}

export function findEmbedding(graph,base,saturated,assigned,obstruction,inspectPair) {
  const seen=new Set(),pending=[]
  let trials=0
  const limit=graph.edges.length>256?12:192
  function test(candidate,fixed) {
    const id=JSON.stringify(candidate)
    if (seen.has(id)) return false
    seen.add(id)
    trials++
    try {
      auditRoundedEmbedding(graph,candidate)
      return true
    } catch (error) {
      failure(error)
      if (error.witness?.edges) {
        pending.push({candidate,edges:error.witness.edges})
        if (fixed) inspectPair(error.witness.edges)
      }
      return false
    }
  }
  // Prioritize a fresh conflict once a move clears the previous pair.
  // Other children remain queued in case a pair requires two moves.
  function expand(fixed,budget) {
    function branch({candidate,edges},visited) {
      const path=new Set(visited)
      path.add(Math.min(...edges)+'/'+Math.max(...edges))
      for (const next of moves(graph,base,candidate,edges,fixed)) {
        if (trials>=budget) break
        const size=pending.length
        if (test(next,fixed)) return next
        if (pending.length===size || path.size>=8) continue
        const last=pending.at(-1),[i,j]=last.edges
        if (!path.has(Math.min(i,j)+'/'+Math.max(i,j))) {
          const found=branch(last,path)
          if (found) return found
        }
      }
      return null
    }
    for (const row of pending) {
      const found=branch(row,[])
      if (found) return found
      if (trials>=budget) break
    }
    return null
  }
  // Try retaining every coordinate before allowing vertex movement.
  const first={points:base.points,bulges:saturated}
  if (!obstruction) {
    if (test(first,true)) return first
    const fixed=expand(true,Math.min(36,limit))
    if (fixed) return fixed
  } else if (obstruction.kind!=='collision') {
    pending.push({candidate:first,edges:obstruction.edges})
  }
  for (const points of alternatives(graph,base,assigned)) {
    if (!points.every(p=>p.every(Number.isFinite)) || !distinct(points)) continue
    const candidate={points,bulges:saturated}
    if (test(candidate,false)) return candidate
    if (trials>=limit) break
  }
  return expand(false,limit)
}

// Try a different single bulge at fixed coordinates, or reassign one
// vertex if the original placement was ruled out. Keep the certified
// embedding if this short search fails to preserve the tangent labels.
export function preferTangents(raw,graph,network,base,initial,found,fixed) {
  if (!found || graph.points.length>12) return found
  const {before,after}=tangentLabels(raw,graph,network,found)
  const same=labels=>before.every((label,i)=>label===labels[i])
  if (same(after)) return found
  function* candidates() {
    const first={points:found.points,bulges:initial}
    yield first
    if (fixed) {
      // Restart at the original magnitudes. Undoing a change to the
      // outer arc alone can reinstate a spurious contact with an inner arc.
      yield* moves(graph,base,first,graph.edges.keys(),true)
      return
    }
    for (const template of [base.points,found.points]) {
      for (const [i,[x,y]] of base.points.entries()) {
        for (const a of [x,neighbor(x,-1),neighbor(x,1)]) {
          for (const b of [y,neighbor(y,-1),neighbor(y,1)]) {
            if (!Number.isFinite(a) || !Number.isFinite(b)) continue
            const next=template.slice()
            next[i]=[a,b]
            if (distinct(next)) yield {points:next,bulges:initial}
          }
        }
      }
    }
  }
  const seen=new Set()
  for (const candidate of candidates()) {
    const key=JSON.stringify(candidate)
    if (seen.has(key)) continue
    seen.add(key)
    if (!same(projectedLabels(graph,candidate))) continue
    try {
      auditRoundedEmbedding(graph,candidate)
      return candidate
    } catch (error) {
      failure(error)
    }
  }
  return found
}
