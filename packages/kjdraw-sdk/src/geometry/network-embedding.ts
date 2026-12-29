import { checkSweep } from './network-sweep.js'
import { between, compare, covers, radical, sign } from './network-order.js'
import { piece, type Piece, type Point, type Value } from './arc-certificate.js'
import { KJValidationError } from '../errors.js'

type Edge = {a:number;b:number;source:Piece}
type Face = {shell:number|null;holes:number[]}
type Param = (edge:Piece,p:Point)=>Value

function fail(reason:string,code='validation_failed'):never {
  throw new KJValidationError('Network embedding audit: '+reason,{status:'refused',code,reason})
}

function labels(n:number) {
  const roots=Int32Array.from({length:n},(_,i)=>i)
  function find(i:number) {
    while (i!==roots[i]) { roots[i]=roots[roots[i]!]!; i=roots[i]! }
    return i
  }
  return {find,join:(i:number,j:number)=>{roots[find(i)]=find(j)}}
}

// Direction on the outgoing side of a directed edge. Equal tangent
// directions are ordered by curvature using one nonzero projection of
// the radius vector, without evaluating or squaring the radius.
function ray(p:Point,e:Piece,h:number) {
  const c=e.circle,d=h&1?-1n:1n,k=d*BigInt(sign(e.m))
  const x=c?k*(c.y*p.w-c.w*p.y):d*e.dx
  const y=c?k*(c.w*p.x-c.x*p.w):d*e.dy
  const u=c?-k*c.w*p.v:0n,v=c?k*c.w*p.u:0n
  const sx=radical(x,u,p.r),sy=radical(y,v,p.r)
  if (!sx && !sy) fail('zero tangent')
  const quadrant=sy<0?(sx<0?2:3):(sx<0?1:0)
  return {x,y,u,v,k,sx,sy,quadrant,w:c?.w??1n}
}

function precedes(p:Point,a:ReturnType<typeof ray>,b:ReturnType<typeof ray>) {
  if (a.quadrant!==b.quadrant) return a.quadrant-b.quadrant
  const cross=radical(a.x*b.y-b.x*a.y+(a.u*b.v-b.u*a.v)*p.r,
    a.u*b.y+a.x*b.v-b.u*a.y-b.x*a.v,p.r)
  if (cross) return -cross
  if (a.k!==b.k) return sign(a.k-b.k)
  if (!a.k) return 0
  const radius=a.sx
    ? a.sx*radical(a.x*b.w-b.x*a.w,a.u*b.w-b.u*a.w,p.r)
    : a.sy*radical(a.y*b.w-b.y*a.w,a.v*b.w-b.v*a.w,p.r)
  return -sign(a.k)*radius
}

function checkWalks(points:Point[],edges:Edge[],walks:number[][]) {
  const origin=new Int32Array(edges.length*2), degree=new Int32Array(points.length)
  const connected=labels(points.length)
  for (const [i,{a,b}] of edges.entries()) {
    origin[2*i]=a; origin[2*i+1]=b
    degree[a]=degree[a]!+1; degree[b]=degree[b]!+1
    connected.join(a,b)
  }
  const descent=new Int32Array(points.length), walk=new Int32Array(origin.length).fill(-1)
  for (const [i,cycle] of walks.entries()) {
    if (!cycle.length) fail('empty walk')
    for (const [j,h] of cycle.entries()) {
      if (!Number.isInteger(h) || walk[h]!==-1) fail('invalid or repeated half-edge')
      walk[h]=i
      const back=cycle[(j+cycle.length-1)%cycle.length]!^1,v=origin[h]!
      if (v!==origin[back]) fail('disconnected walk')
      if (degree[v]===1) continue
      const p=points[v]!
      const order=precedes(p,ray(p,edges[h>>1]!.source,h),ray(p,edges[back>>1]!.source,back))
      if (!order) fail('ambiguous vertex turn')
      if (order>0) descent[v]=descent[v]!+1
    }
  }
  if (walk.includes(-1)) fail('missing half-edge')
  // The successor relation is a permutation. Every cycle has a descent,
  // so one descent proves that there is one cyclically sorted fan.
  for (let i=0;i<degree.length;i++) {
    if (!degree[i] || (degree[i]!>1 && descent[i]!==1)) fail('incorrect cyclic order')
  }
  return {walk,component:points.map((_,i)=>connected.find(i))}
}

type Probe={x:bigint;d:bigint}
type Event={height:Value;before:number;after:number;root:number}
const axis=(p:Point,y:boolean):Value=>({a:y?p.y:p.x,b:y?p.v:p.u,r:p.r,w:p.w})

// Traverse from +Y down for x=q or from -X to the right for y=q.
// Solve directly on the implicit support. No source interval lookup,
// winding cache, section schedule or face label from the builder is used.
function crossings(e:Edge,q:Probe,y:boolean,param:Param,add:(v:Value,forward:boolean)=>void,
    points:Point[]) {
  const s=e.source,c=s.circle,{x,d}=q
  // A regular probe strictly inside the checked projection must cut the
  // atom. Endpoint sides determine the complete set of crossing signs,
  // independently of the membership and source-parameter tests below.
  const level={a:x,b:0n,r:0n,w:d}
  const a=compare(axis(points[e.a]!,y),level),b=compare(axis(points[e.b]!,y),level)
  if (!a || !b) fail('nonregular section endpoint')
  if (!c) {
    const delta=y?s.dy:s.dx
    const step=x-(y?s.a.y:s.a.x)*d
    const h=(y?s.a.x:s.a.y)*d*delta+step*(y?s.dx:s.dy)
    const k=delta>0n?1n:-1n
    // The caller already proved strict containment in the projected
    // atomic interval. A line has a unique point at this coordinate.
    if (!delta) fail('section parallel to segment')
    if (a===b || (delta>0n)!==(a<0)) fail('incorrect section direction')
    add({a:k*h,b:0n,r:0n,w:k*d*delta},delta>0n)
    return
  }
  const r=c.rr*d*d-(c.w*x-(y?c.y:c.x)*d)**2n
  if (r<=0n) fail('missing transverse arc')
  let pending=a===b?3:(a<0?1:2)
  for (const branch of [-1n,1n]) {
    const p={x:y?c.x*d:x*c.w,y:y?x*c.w:c.y*d,u:y?branch:0n,v:y?0n:branch,r,w:c.w*d}
    if (!covers(s,p)) continue
    const t=param(s,p)
    if (compare(param(s,points[e.a]!),t)>=0 || compare(t,param(s,points[e.b]!))>=0) continue
    const height=axis(p,!y),forward=(y?branch:-branch)*s.m>0n
    // Also bind the sign to the emitted height. Swapping *both* signs
    // preserves their set but exchanges the two sides of a face.
    const side=radical(height.a*c.w-(y?c.x:c.y)*height.w,height.b*c.w,height.r)
    const bit=forward?1:2
    if (!side || forward!==((side<0)===(y?s.m<0n:s.m>0n)) || !(pending&bit))
      fail('incorrect section direction')
    pending&=~bit
    add(height,forward)
  }
  if (pending) fail('incomplete section crossings')
}

// Maintain a sorted sequence in short blocks. Erasure uses the old
// identity only (the branch can already be absent at the new probe).
// A changed predecessor has to certify its gap again after *all* edits.
function sectionOrder(n:number) {
  const blocks:number[][]=[],owner=new Map<number,number[]>()
  const next=new Int32Array(n+1).fill(n),prev=new Int32Array(n+1).fill(n)
  const changed=new Set<number>()
  function link(a:number,b:number) {
    next[a]=b; prev[b]=a; changed.add(a)
  }
  function erase(id:number) {
    const block=owner.get(id)
    if (!block) fail('missing active branch')
    link(prev[id]!,next[id]!)
    changed.delete(id)
    owner.delete(id)
    block.splice(block.indexOf(id),1)
    if (!block.length) blocks.splice(blocks.indexOf(block),1)
  }
  function insert(id:number,order:(a:number,b:number)=>number) {
    if (owner.has(id)) fail('duplicate active branch')
    let l=0,r=blocks.length
    while (l<r) {
      const m=(l+r)>>>1
      if (order(blocks[m]!.at(-1)!,id)<0) l=m+1
      else r=m
    }
    if (!blocks.length) blocks.push([])
    const block=blocks[Math.min(l,blocks.length-1)]!
    l=0; r=block.length
    while (l<r) {
      const m=(l+r)>>>1
      if (order(block[m]!,id)<0) l=m+1
      else r=m
    }
    const after=block[l]??n
    link(prev[after]!,id)
    link(id,after)
    block.splice(l,0,id)
    owner.set(id,block)
    if (block.length>512) {
      const tail=block.splice(256)
      blocks.splice(blocks.indexOf(block)+1,0,tail)
      for (const h of tail) owner.set(h,tail)
    }
  }
  function gaps(accept:(a:number,b:number)=>void) {
    for (const h of changed) accept(h,next[h]!)
    changed.clear()
  }
  return {insert,erase,gaps}
}

// Independently recover the exterior walk of each component without
// using sections or the order in which the components were discovered.
// The open ray west of a leftmost point escapes that component.
function checkNesting(points:Point[],edges:Edge[],walks:number[][],faces:Face[],
    component:number[],walk:Int32Array,param:Param) {
  const left:(Value|undefined)[]=new Array(points.length)
  const vertex=new Int32Array(points.length).fill(-1)
  const dart=new Int32Array(points.length).fill(-1)
  for (const [v,p] of points.entries()) {
    const id=component[v]!,x=axis(p,false)
    if (!left[id] || compare(x,left[id]!)<0) {
      left[id]=x
      vertex[id]=v
    }
  }
  // An arc can attain a smaller abscissa strictly inside the edge.
  // At its left pole the upward dart has the west side on its left.
  for (const [i,{a,b,source:s}] of edges.entries()) {
    const c=s.circle
    if (!c) continue
    const id=component[a]!,p={x:c.x,y:c.y,u:-1n,v:0n,r:c.rr,w:c.w},x=axis(p,false)
    if (compare(x,left[id]!)>=0 || !covers(s,p)) continue
    const t=param(s,p)
    if (compare(param(s,points[a]!),t)>=0 || compare(t,param(s,points[b]!))>=0) continue
    left[id]=x
    vertex[id]=-1
    dart[id]=2*i+Number(s.m>0n)
  }
  // At a minimum vertex all rays point into the closed right half-plane.
  // Take the last germ in [-pi/2,pi/2], including the curvature tie.
  function candidate(v:number,h:number) {
    const id=component[v]!
    if (v!==vertex[id]) return
    const prev=dart[id]!
    if (prev<0) { dart[id]=h; return }
    const p=points[v]!,a=ray(p,edges[prev>>1]!.source,prev),b=ray(p,edges[h>>1]!.source,h)
    if (a.sx<0 || b.sx<0) fail('inconsistent minimum tangent')
    if ((a.sy<0)!==(b.sy<0) ? a.sy<0 : precedes(p,a,b)<0) dart[id]=h
  }
  for (const [i,e] of edges.entries()) {
    candidate(e.a,2*i)
    candidate(e.b,2*i+1)
  }
  // A component in a bounded face lies strictly to the right of
  // the enclosing component's minimum. This also excludes cycles.
  const root=(w:number)=>component[edges[walks[w]![0]!>>1]!.a]!
  for (const f of faces) {
    const parent=f.shell===null ? undefined : left[root(f.shell)]
    for (const w of f.holes) {
      const id=root(w)
      if (walk[dart[id]!]!==w) fail('incorrect exterior walk')
      if (parent && compare(parent,left[id]!)>=0) fail('impossible component nesting')
    }
  }
}

// Reconstruct the full projection from the two directed endpoint
// tangents. This independently checks pole membership and the final
// range, without using covers, a section probe or the source parameter.
function checkProjection(s:Piece,a:Point,b:Point,y:boolean,lo:Value,hi:Value) {
  const c=s.circle!
  const u=axis(a,y),v=axis(b,y),order=compare(u,v)
  const center=y?c.y:c.x,other=y?c.x:c.y
  const direction=(y?1:-1)*sign(s.m)
  function side(p:Point,start:boolean) {
    const t=axis(p,!y)
    const offset=radical(c.w*t.a-other*t.w,c.w*t.b,t.r)
    if (offset) return direction*offset
    // At a pole use the one-sided derivative sign immediately inside
    // the span. The start departs towards the center, the end arrives.
    const h=axis(p,y)
    const pole=radical(c.w*h.a-center*h.w,c.w*h.b,h.r)
    if (!pole) fail('missing radial direction')
    return start?-pole:pole
  }
  const enter=side(a,true),leave=side(b,false)
  // A proper arc can turn at most twice. Opposite signs give one
  // extremum. Equal signs and reversed endpoint order give both.
  if (enter===leave && !order) fail('ambiguous circular projection')
  const both=enter===leave && order===enter
  const low=both || enter<leave
  const high=both || enter>leave
  const expectedLo=low?{a:center,b:-1n,r:c.rr,w:c.w}:(order<0?u:v)
  const expectedHi=high?{a:center,b:1n,r:c.rr,w:c.w}:(order>0?u:v)
  if (compare(lo,expectedLo) || compare(hi,expectedHi)) fail('incomplete circular projection')
}

type Level=Value & {column:number}

// Prove coverage per directed branch, independently of spans, rank(),
// the active set and the start/end buckets. Only the actual residence
// intervals in the section order (or individual direct hits) count.
function sectionCertificate(edges:Edge[],coords:Level[],bounds:Level[],events:Level[],gaps:number[]) {
  // A probe in gap k lies between sorted events k-1 and k. Probes were
  // selected from right to left. Equal event coordinates stay together.
  let left=gaps.length
  for (let k=0;k<events.length;k++) {
    if (left && gaps[left-1]===k) left--
    events[k]!.column=gaps.length-left
  }
  if (left || bounds.length!==2*edges.length) fail('incomplete section levels')
  const cursor=new Int32Array(2*edges.length)
  for (const [i,{a,b}] of edges.entries()) {
    const lo=bounds[2*i]!.column,hi=bounds[2*i+1]!.column
    const u=coords[a]!.column,v=coords[b]!.column
    if (lo<0 || lo>u || lo>v || hi<u || hi<v) fail('invalid section levels')
    // A regular probe inside the projection sees both branches except
    // between the endpoints. There only the direction from a to b occurs.
    cursor[2*i]=lo===v && v<u?u:lo
    cursor[2*i+1]=lo===u && u<v?v:lo
  }
  function accept(h:number,start:number,end:number) {
    const {a,b}=edges[h>>1]!
    const l=coords[h&1?a:b]!.column,r=coords[h&1?b:a]!.column
    if (cursor[h]!==start || end<=start || end>bounds[h|1]!.column ||
        (l<r && start<l && end>l)) fail('invalid section run')
    cursor[h]=end===l && l<r?r:end
  }
  function finish() {
    for (let h=0;h<cursor.length;h++)
      if (cursor[h]!==bounds[h|1]!.column) fail('incomplete section schedule')
  }
  return {accept,finish}
}

// A connected plane graph has one boundary walk per complementary
// region, bridges included. Verify actual connectivity, not just Euler's
// equation. No inter-component section is needed in this case. The
// westernmost germ still independently identifies the exterior walk.
export function checkJoinedEmbedding(points:Point[],edges:Edge[],walks:number[][],faces:Face[],param:Param):void {
  if (points.length-edges.length+faces.length!==2 || walks.length!==faces.length) {
    checkEmbedding(points,edges,walks,faces,param)
    return
  }
  const {walk,component}=checkWalks(points,edges,walks)
  if (!component.length || component.some(c=>c!==component[0])) fail('incorrect joined connectivity')
  const used=new Uint8Array(walks.length)
  for (const [i,f] of faces.entries()) {
    if (i===0 ? f.shell!==null || f.holes.length!==1 : f.shell===null || f.holes.length!==0)
      fail('incorrect connected boundary')
    const id=i===0?f.holes[0]!:f.shell!
    if (!Number.isInteger(id) || used[id]!==0) fail('incorrect connected walk')
    used[id]=1
  }
  checkNesting(points,edges,walks,faces,component,walk,param)
}

export function checkEmbedding(points:Point[],edges:Edge[],walks:number[][],faces:Face[],param:Param) {
  const {walk,component}=checkWalks(points,edges,walks)
  const missing=new Set(component), count=missing.size
  if (points.length-edges.length+faces.length!==1+count || walks.length!==count+faces.length-1)
    fail('incorrect Euler counts')
  const outside=walks.length
  const switchToWitnesses=Symbol('section work limit')
  const sectionLimit=8_388_608
  let joined=labels(outside+1),witnessColumns:number|undefined
  const exterior=new Map<number,number>()
  let probes=0,visits=0
  function sections(y:boolean) {
    const level=(p:Point):Level=>({...axis(p,y),column:-1})
    const coords=points.map(level),events=coords.slice(),bounds:Level[]=[]
    const ranges=new Map<number,{lo:Value;hi:Value}>()
    for (const [i,x] of coords.entries()) {
      const id=component[i]!
      if (!missing.has(id)) continue
      const r=ranges.get(id)
      if (!r) ranges.set(id,{lo:x,hi:x})
      else {
        if (compare(x,r.lo)<0) r.lo=x
        if (compare(x,r.hi)>0) r.hi=x
      }
    }
    // Vertex ranges suffice to select witnesses. Edge ranges also need
    // interior extrema, including both extremes of a major circular arc.
    // Reuse the two projection levels while consecutive atoms share a
    // carrier. Probe gaps use upper_bound, so identical levels always
    // receive the same column. Each atom still checks both extrema.
    let carrier:Piece|undefined
    let extrema:{p:Point;z:Level}[]=[]
    for (const {a,b,source:s} of edges) {
      let lo=coords[a]!,hi=coords[b]!
      if (compare(lo,hi)>0) [lo,hi]=[hi,lo]
      const c=s.circle
      if (c && s!==carrier) {
        carrier=s
        extrema=[]
        for (const k of [-1n,1n]) {
          const p={x:c.x,y:c.y,u:y?0n:k,v:y?k:0n,r:c.rr,w:c.w}
          const z=level(p)
          events.push(z)
          extrema.push({p,z})
        }
      }
      if (c) for (const {p,z} of extrema) {
        if (!covers(s,p)) continue
        const t=param(s,p)
        if (compare(param(s,points[a]!),t)>=0 || compare(t,param(s,points[b]!))>=0) continue
        if (compare(z,lo)<0) lo=z
        if (compare(z,hi)>0) hi=z
      }
      if (c) checkProjection(s,points[a]!,points[b]!,y,lo,hi)
      bounds.push(lo,hi)
    }
    events.sort(compare)
    const probesHere:Probe[]=[],gaps:number[]=[]
    let previous:Value|undefined
    for (const {lo,hi} of [...ranges.values()].sort((a,b)=>compare(b.lo,a.lo))) {
      if (!compare(lo,hi) || (previous && compare(previous,hi)<0)) continue
      let l=0,h=events.length
      while (l<h) {
        const m=(l+h)>>>1
        if (compare(events[m]!,lo)<=0) l=m+1
        else h=m
      }
      if (!l || l===events.length || compare(events[l-1]!,lo)) fail('nonadjacent section')
      const q=between(lo,events[l]!)
      if (!q) fail('cannot isolate section','precision_exhausted')
      previous={a:q.x,b:0n,r:0n,w:q.d}
      if (compare(lo,previous)>=0 || compare(previous,hi)>=0) fail('invalid section')
      if (gaps.length && l>=gaps[gaps.length-1]!) fail('unordered section probes')
      gaps.push(l)
      probesHere.push(q)
    }
    const certificate=sectionCertificate(edges,coords,bounds,events,gaps)
    // A branch can start, end or turn around only at an endpoint
    // projection or a support extremum. Between these cuts its identity
    // is the directed half-edge whose left side faces the probe origin.
    // Complete atomic splitting forbids swaps of surviving branches.
    // Replaying just the changed gaps therefore certifies the same joins
    // as a full traversal, including on disconnected stacks of closed loops.
    if (probesHere.length>8) {
      probesHere.reverse()
      probes+=probesHere.length
      const columns=probesHere.map(q=>({a:q.x,b:0n,r:0n,w:q.d}))
      function rank(v:Value) {
        let l=0,r=columns.length
        while (l<r) {
          const m=(l+r)>>>1
          if (compare(columns[m]!,v)<0) l=m+1
          else r=m
        }
        return l
      }
      type Start={i:number;end:number}
      const starts=columns.map(():Start[]=>[]),ends=columns.map(():number[]=>[])
      for (let i=0;i<edges.length;i++) {
        const lo=bounds[2*i]!,hi=bounds[2*i+1]!
        const l=rank(lo),r=rank(hi)
        if (l===r) continue
        const e=edges[i]!,cuts=[l,r]
        if (e.source.circle) {
          cuts.push(rank(coords[e.a]!),rank(coords[e.b]!))
          cuts.sort((a,b)=>a-b)
        }
        for (let j=1;j<cuts.length;j++) {
          const start=cuts[j-1]!,end=cuts[j]!
          if (start<end) starts[start]!.push({i,end})
        }
      }
      const sentinel=walk.length,sequence=sectionOrder(sentinel)
      const entered=new Int32Array(sentinel).fill(-1)
      for (const [j,q] of probesHere.entries()) {
        for (const h of ends[j]!) {
          sequence.erase(h)
          certificate.accept(h,entered[h]!,j)
          entered[h]=-1
        }
        const heights=new Map<number,Value>(),first=new Map<number,number>()
        function sample(i:number) {
          if (++visits>sectionLimit) throw switchToWitnesses
          crossings(edges[i]!,q,y,param,(v,forward)=>{
            const h=2*i+Number(!forward)
            if (heights.has(h)) fail('duplicate transverse branch')
            heights.set(h,v)
          },points)
        }
        function height(h:number) {
          if (!heights.has(h)) sample(h>>1)
          const v=heights.get(h)
          if (!v) fail('missing transverse branch')
          return v
        }
        function order(a:number,b:number) {
          const c=compare(height(a),height(b))
          if (!c) fail('unsplit section event')
          return y?c:-c
        }
        for (const {i,end} of starts[j]!) {
          const root=component[edges[i]!.a]!
          sample(i)
          if (!heights.has(2*i) && !heights.has(2*i+1)) fail('empty transverse interval')
          for (let h=2*i;h<=2*i+1;h++) {
            if (!heights.has(h)) continue
            sequence.insert(h,order)
            entered[h]=j
            ends[end]?.push(h)
            if (!missing.has(root)) continue
            const previous=first.get(root)
            if (previous===undefined || order(h,previous)<0) first.set(root,h)
          }
        }
        // At its first appearance a component has no surviving branches.
        for (const [root,h] of first) {
          exterior.set(root,walk[h]!)
          missing.delete(root)
        }
        sequence.gaps((a,b)=>{
          if (a!==sentinel && b!==sentinel && order(a,b)>=0) fail('inverted section')
          joined.join(a===sentinel?outside:walk[a^1]!,b===sentinel?outside:walk[b]!)
        })
      }
      for (let h=0;h<sentinel;h++)
        if (entered[h]!>=0) certificate.accept(h,entered[h]!,columns.length)
      certificate.finish()
      return
    }
    // At most eight probes remain. Scan the already certified bounds
    // directly instead of allocating and sorting two more edge tables.
    for (const [j,q] of probesHere.reverse().entries()) {
      probes++
      const coord={a:q.x,b:0n,r:0n,w:q.d}
      const hits:Event[]=[]
      for (let i=0;i<edges.length;i++) {
        if (compare(bounds[2*i]!,coord)>=0 || compare(bounds[2*i+1]!,coord)<=0) continue
        if (++visits>sectionLimit) throw switchToWitnesses
        const e=edges[i]!,start=hits.length
        crossings(e,q,y,param,(height,forward)=>{
          const h=2*i+Number(!forward)
          hits.push({height,before:walk[h]!,after:walk[h^1]!,root:component[e.a]!})
          certificate.accept(h,j,j+1)
        },points)
        if (hits.length===start) fail('empty transverse interval')
      }
      hits.sort((a,b)=>y?compare(a.height,b.height):compare(b.height,a.height))
      const seen=new Set<number>()
      let last=outside
      for (const [i,hit] of hits.entries()) {
        if (i && !compare(hits[i-1]!.height,hit.height)) fail('unsplit section event')
        if (!seen.has(hit.root)) {
          const prior=exterior.get(hit.root)
          if (prior!==undefined && prior!==hit.before) fail('inconsistent exterior')
          exterior.set(hit.root,hit.before)
          missing.delete(hit.root)
          seen.add(hit.root)
        }
        joined.join(last,hit.before)
        last=hit.after
      }
      joined.join(last,outside)
    }
    certificate.finish()
  }
  try {
    if (missing.size) sections(false)
    if (missing.size) sections(true)
  } catch (error) {
    if (error!==switchToWitnesses) throw error
    // Restart from empty evidence. Keep X witnesses when supplementing
    // purely vertical components in the rotated frame.
    joined=labels(outside+1)
    exterior.clear()
    for (const id of component) missing.add(id)
    const witness={component,missing,accept:(id:number,below:number,neighbor?:number)=>{
      exterior.set(id,walk[below]!)
      joined.join(walk[below]!,neighbor===undefined?outside:walk[neighbor]!)
    }}
    witnessColumns=checkSweep(points,edges,param,witness).columns
    if (missing.size) {
      const rotated=points.map(p=>({x:p.y,y:-p.x,u:p.v,v:-p.u,w:p.w,r:p.r}))
      const turn=(p:Piece['a'])=>({x:p.y,y:-p.x})
      const transformed=edges.map(({a,b,source:s})=>({
        a,b,source:piece(turn(s.a),turn(s.b),s.ring,s.m,s.n),
      }))
      witnessColumns+=checkSweep(rotated,transformed,param,witness).columns
    }
  }
  if (missing.size) fail('component missing from sections')
  const holes=new Set(exterior.values()),claimed=new Set<number>(),regions=new Set<number>()
  function claim(w:number,hole:boolean) {
    if (!Number.isInteger(w) || !walks[w] || claimed.has(w) || holes.has(w)!==hole) fail('invalid shell or hole')
    claimed.add(w)
    return joined.find(w)
  }
  for (const [i,f] of faces.entries()) {
    if ((i===0)!==(f.shell===null)) fail('invalid exterior label')
    const root=f.shell===null?joined.find(outside):claim(f.shell,false)
    if (regions.has(root)) fail('split face label')
    regions.add(root)
    for (const w of f.holes) if (claim(w,true)!==root) fail('incorrect face ownership')
  }
  if (claimed.size!==walks.length) fail('unclaimed walk')
  checkNesting(points,edges,walks,faces,component,walk,param)
  const stats={components:count,halfEdges:walk.length,faces:faces.length,sections:probes,visits}
  return witnessColumns===undefined
    ? Object.freeze({method:'fan-and-sections' as const,...stats})
    : Object.freeze({method:'fan-and-witnesses' as const,...stats,witnessColumns})
}