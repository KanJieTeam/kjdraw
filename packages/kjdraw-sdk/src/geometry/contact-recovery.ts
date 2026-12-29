import type { AngularCuts, Trim } from './angular-cuts.js'
import { at, compare, covers, floorRoot, intersections, radical, type Piece, type Point, type Value } from './arc-certificate.js'
import { solveContactRanks, type RankClause, type RankTest } from './contact-ranks.js'

type Box={left:bigint;right:bigint;low:bigint;high:bigint}
type Source=Piece & {trim?:Trim;box:Box}
type Site=NonNullable<ReturnType<AngularCuts['rankedSite']>>
type Moving={id:number;site:Site;joint:symbol}
type Half={source:Source;owner:AngularCuts;ranges:[Point,Point][];tips:Set<Point>;seen:Map<Point,Set<Point>>;
  fixedBox?:Box;occupied?:(x:Value)=>boolean;near?:(x:Value)=>Point[]}
type Term=RankClause[number]
type Contact={covered:boolean;clear:(Term|false)[]}
const X=(p:Point):Value=>({a:p.x,b:p.u,r:p.r,w:p.w})

// Use the original outward source boxes, before any trim is moved or
// bound to a subarc. Closed comparisons retain tangencies at a box seam.
function meets(a:Box,b:Box) {
  return a.left<=b.right && a.right>=b.left && a.low<=b.high && a.high>=b.low
}

function joined(a:Box,b:Box):Box {
  return {left:a.left<b.left?a.left:b.left,right:a.right>b.right?a.right:b.right,
    low:a.low<b.low?a.low:b.low,high:a.high>b.high?a.high:b.high}
}

// Build only over fixed pieces. Opposite uses of the same chord have
// opposite signed bulges. Never identify complementary semicircles.
function fixedIndex(fixed:Source[],region:Box) {
  const seen=new Set<string>(),pieces:Source[]=[]
  for (const s of fixed) {
    if (!meets(s.box,region)) continue
    const {a,b,m,n}=s
    const back=a.x>b.x || (a.x===b.x && a.y>b.y)
    const key=(back?[b.x,b.y,a.x,a.y,-m,n]:[a.x,a.y,b.x,b.y,m,n]).map(v=>v.toString(16)).join(',')
    if (seen.has(key)) continue
    seen.add(key)
    pieces.push(s)
  }
  // The one-based heap need not have a power-of-two leaf count.
  // Every internal box contains both children regardless of sort order.
  const size=pieces.length
  const horizontal=region.right-region.left>=region.high-region.low
  const center=({box:b}:Source)=>horizontal?b.left+b.right:b.low+b.high
  pieces.sort((a,b)=>{const x=center(a),y=center(b);return x<y?-1:x>y?1:0})
  const boxes:Box[]=new Array(2*size)
  for (let i=0;i<size;i++) boxes[size+i]=pieces[i]!.box
  for (let i=size-1;i>0;i--) boxes[i]=joined(boxes[2*i]!,boxes[2*i+1]!)
  let visits=2097152
  return (box:Box,accept:(s:Source)=>boolean)=>{
    function visit(i:number):boolean {
      if (--visits<0) return false
      if (!meets(box,boxes[i]!)) return true
      if (i>=size) return accept(pieces[i-size]!)
      return visit(2*i) && visit(2*i+1)
    }
    return !size || visit(1)
  }
}

// A fixed root issues unconditional tests. Each interior tip needs
// only its nearest blocker on each side. ge means proxy x < root x,
// le means proxy x > root x. Keep the original strict test itself.
function tighten(cuts:Map<number,{x:Value;term:Term}>,c:Contact,x:Value):boolean {
  for (const term of c.clear) {
    if (!term) return false
    const le=term[1]==='le',key=2*term[0]+Number(le)
    const prev=cuts.get(key)
    if (!prev || (le ? compare(x,prev.x)>0 : compare(x,prev.x)<0)) cuts.set(key,{x,term})
  }
  return true
}

type CircleBox={x0:bigint;x1:bigint;y0:bigint;y1:bigint;r0:bigint;r1:bigint}
type CircleNode=CircleBox & ({id:number;owner:AngularCuts}|{children:[CircleNode,CircleNode]})

// Bounds in doubled lattice units. The same inequalities are exact
// for two leaves. Equality at either bound is a possible tangency.
function mayIntersect(a:CircleBox,b:CircleBox) {
  const gap=(l:bigint,h:bigint)=>l>0n?l:h<0n?-h:0n
  const far=(l:bigint,h:bigint)=>-l>h?-l:h
  const x=a.x0-b.x1,X=a.x1-b.x0,y=a.y0-b.y1,Y=a.y1-b.y0
  const dx=gap(x,X),dy=gap(y,Y),sum=a.r1+b.r1
  if (dx*dx+dy*dy>sum*sum) return false
  const dr=gap(a.r0-b.r1,a.r1-b.r0)
  if (!dr) return true
  const ux=far(x,X),uy=far(y,Y)
  return ux*ux+uy*uy>=dr*dr
}

// Index entire carriers, never the current endpoints. Fixed pieces
// impose unary constraints and need no place in this dependency graph.
type EmitPair=(a:AngularCuts,b:AngularCuts)=>boolean
function contactIslands(halves:Half[]):Half[][]
function contactIslands(halves:Half[],emit:EmitPair):boolean
function contactIslands(halves:Half[],emit?:EmitPair):Half[][]|boolean {
  const ids=new Map<AngularCuts,number>()
  const leaves:(CircleBox & {id:number;owner:AngularCuts})[]=[]
  for (const {source:s,owner} of halves) {
    if (ids.has(owner)) continue
    const id=leaves.length,x=s.a.x+s.b.x,y=2n*s.a.y,r=s.dx<0n?-s.dx:s.dx
    ids.set(owner,id)
    leaves.push({x0:x,x1:x,y0:y,y1:y,r0:r,r1:r,id,owner})
  }
  if (leaves.length<2) return emit ? true : [halves]
  const parent=leaves.map(v=>v.id),weight=leaves.map(()=>1)
  function root(i:number):number {
    while (parent[i]!==i) {
      parent[i]=parent[parent[i]!]!
      i=parent[i]!
    }
    return i
  }
  function build(list:typeof leaves):CircleNode {
    if (list.length===1) return list[0]!
    const first=list[0]!
    let {x0,x1,y0,y1,r0,r1}=first
    for (const v of list) {
      if (v.x0<x0) x0=v.x0
      if (v.x1>x1) x1=v.x1
      if (v.y0<y0) y0=v.y0
      if (v.y1>y1) y1=v.y1
      if (v.r0<r0) r0=v.r0
      if (v.r1>r1) r1=v.r1
    }
    const axis=x1-x0>=y1-y0?'x0':'y0'
    const key=r1-r0>x1-x0 && r1-r0>y1-y0?'r0':axis
    list.sort((a,b)=>a[key]<b[key]?-1:a[key]>b[key]?1:0)
    const mid=list.length>>1
    return {x0,x1,y0,y1,r0,r1,children:[build(list.slice(0,mid)),build(list.slice(mid))]}
  }
  let visits=4194304
  function cross(a:CircleNode,b:CircleNode):boolean {
    if (--visits<0) return false
    if (!mayIntersect(a,b)) return true
    if ('children' in a) return cross(b,a.children[0]) && cross(b,a.children[1])
    if ('children' in b) return cross(a,b.children[0]) && cross(a,b.children[1])
    // A cycle edge still carries roots, even when its owners already
    // belong to the same component. Enumerate independently of union.
    if (emit) return emit(a.owner,b.owner)
    let i=root(a.id),j=root(b.id)
    if (i!==j) {
      if (weight[i]!<weight[j]!) [i,j]=[j,i]
      parent[j]=i
      weight[i]=weight[i]!+weight[j]!
    }
    return true
  }
  function within(node:CircleNode):boolean {
    if ('id' in node) return true
    const [left,right]=node.children
    return within(left) && within(right) && cross(left,right)
  }
  // A partial search cannot justify separating any groups.
  const complete=within(build(leaves))
  if (emit) return complete
  if (!complete) return [halves]
  const parts=new Map<number,Half[]>()
  for (const h of halves) {
    const k=root(ids.get(h.owner)!)
    const part=parts.get(k)
    if (part) part.push(h)
    else parts.set(k,[h])
  }
  return [...parts.values()]
}

// A final, bounded proposal after a finite search truncation. The caller
// provides a fresh trial. Never reuse a partially moved graph on failure.
export function recoverContacts(all:readonly Source[],bits:number):boolean {
  const halves:Half[]=[],fixed:Source[]=[],index=new Map<number,Half>()
  for (const source of all) {
    const t=source.trim
    if (!t) { fixed.push(source); continue }
    const id=2*t.owner.group+Number((source.m<0n)===(source.dx<0n))
    let h=index.get(id)
    if (!h) {
      h={source,owner:t.owner,ranges:[],tips:new Set(),seen:new Map()}
      index.set(id,h)
      halves.push(h)
    }
    // Endpoints are interned by exact phase within each owner. Copies
    // contribute identical inequalities but retain every directed use
    // in the original all[] for subdivision, motion and contact audits.
    const a=t.index?t.end:t.start,b=t.index?t.start:t.end
    let ends=h.seen.get(a)
    if (!ends) { ends=new Set(); h.seen.set(a,ends) }
    if (ends.has(b)) continue
    ends.add(b)
    h.tips.add(a)
    h.tips.add(b)
    h.ranges.push([a,b])
  }
  if (!halves.length) return false
  const region=halves.reduce((b,h)=>joined(b,h.source.box),halves[0]!.source.box)
  const query=fixedIndex(fixed,region)
  let proposed=false
  for (const part of contactIslands(halves)) {
    // Stationary families and isolated circles without any possible
    // fixed contact retain their already ordered points. A failed probe
    // (including index exhaustion) never proves absence.
    if (!part.some(h=>[...h.tips].some(p=>h.owner.motionBounds(p)))) continue
    if (part.every(h=>h.owner===part[0]!.owner) && query(part[0]!.source.box,()=>false)) continue
    if (!recoverIsland(part,query,bits,fixed.length)) return false
    proposed=true
  }
  return proposed
}

type Span={low:Value;high:Value}

// An ordered array of closed intervals and prefix maxima. A binary
// search finds the prefix whose starts are <= x. For enumeration skip
// a whole subtree only if its greatest end is strictly below x.
function intervalIndex<T extends Span>(entries:T[]) {
  entries.sort((a,b)=>compare(a.low,b.low))
  const n=entries.length
  const max=(a:Value,b:Value)=>compare(a,b)>0?a:b
  const high:Value[]=new Array(2*n)
  for (let i=0;i<n;i++) high[n+i]=entries[i]!.high
  for (let i=n-1;i>0;i--) high[i]=max(high[2*i]!,high[2*i+1]!)
  const prefix:Value[]=[]
  for (const e of entries) prefix.push(prefix.length?max(prefix[prefix.length-1]!,e.high):e.high)
  function end(x:Value) {
    let i=0,j=n
    while (i<j) {
      const k=(i+j)>>>1
      if (compare(entries[k]!.low,x)<=0) i=k+1
      else j=k
    }
    return i
  }
  function contains(x:Value) {
    const i=end(x)
    return i>0 && compare(prefix[i-1]!,x)>=0
  }
  function hits(x:Value) {
    const result:T[]=[]
    function collect(i:number) {
      if (compare(high[i]!,x)<0) return
      if (i>=n) result.push(entries[i-n]!)
      else { collect(2*i); collect(2*i+1) }
    }
    // Decompose [0,end) in the iterative segment tree. Every selected
    // leaf occurs exactly once, even if n is not a power of two.
    let l=n,r=n+end(x)
    while (l<r) {
      if (l&1) collect(l++)
      if (r&1) collect(--r)
      l>>=1
      r>>=1
    }
    return result
  }
  return {contains,hits}
}

// Use the same closed support traversal for both passes. Each emitted
// pair consumes two units of the final 262144-unit scan budget. Discard
// the entire table on either traversal or pair exhaustion.
function sparsePairs(halves:Half[]):number[][]|undefined {
  const members=new Map<AngularCuts,number[]>()
  const pairs:number[][]=halves.map(()=>[])
  for (const [i,h] of halves.entries()) {
    const row=members.get(h.owner)
    if (row) row.push(i)
    else members.set(h.owner,[i])
  }
  let remaining=131072
  const complete=contactIslands(halves,(a,b)=>{
    for (const i of members.get(a)!) for (const j of members.get(b)!) {
      if (!meets(halves[i]!.source.box,halves[j]!.source.box)) continue
      if (--remaining<0) return false
      pairs[Math.max(i,j)]!.push(Math.min(i,j))
    }
    return true
  })
  if (!complete) return
  for (const row of pairs) row.sort((a,b)=>a-b)
  return pairs
}

// Round outwards on a finer lattice without converting a radical
// or its coefficient to binary64. The denominator is positive.
function scaledRange(x:Value) {
  const a=x.a<<96n,b=x.b<<96n,square=b*b*x.r
  const lower=floorRoot(square),upper=lower*lower===square ? lower : lower+1n
  const floor=(n:bigint)=>n<0n ? (n+1n)/x.w-1n : n/x.w
  return {left:floor(a+(b<0n ? -upper : lower)),right:-floor(-a-(b<0n ? -lower : upper))}
}

// A trim never crosses a horizontal diameter in one half. Its whole
// projection is enclosed by its tips, including their old hulls and
// the cells of every possible placement, even before selection.
function trimBox(h:Half):Box {
  const s=h.source
  const x=(s.a.x+s.b.x)<<95n,y=s.a.y<<96n
  const radius=(s.dx<0n ? -s.dx : s.dx)<<95n
  let left=x+radius,right=x-radius
  function cover(value:Value) {
    const r=scaledRange(value)
    if (r.left<left) left=r.left
    if (r.right>right) right=r.right
  }
  for (const p of h.tips) {
    cover(X(p))
    const e=h.owner.motionBounds(p)
    if (!e) continue
    cover(e.low)
    cover(e.high)
    if (e.axis!==undefined) continue
    const site=h.owner.rankedSite(p)
    if (site) {
      cover(site.cellLow)
      cover(site.cellHigh)
    }
  }
  // Vertical distance decreases with horizontal distance from center.
  // A straddling projection must include the pole, not just both ends.
  const min=left>x ? left-x : right<x ? x-right : 0n
  const max=x-left>right-x ? x-left : right-x
  const rise=(d:bigint)=>d>=radius ? 0n : radius*radius-d*d
  const inner=floorRoot(rise(max)),outer2=rise(min),root=floorRoot(outer2)
  const outer=root*root===outer2 ? root : root+1n
  return (s.m<0n)!==(s.dx<0n)
    ? {left,right,low:y+inner,high:y+outer}
    : {left,right,low:y-outer,high:y-inner}
}

type MotionWindow={motion:Span;site:Pick<Site,'cellLow'|'cellHigh'>|undefined}

// Both sources are horizontal diameters. Work in doubled source
// coordinates so even an odd diameter has an integer center and radius.
// Trim boxes use the finer 2^96 lattice. Only a common root in their
// closed intersection can constrain either pass of the rank solver.
function rootInBox(a:Source,b:Source,u:Box,v:Box,window?:MotionWindow):boolean {
  const left=u.left>v.left ? u.left : v.left
  const right=u.right<v.right ? u.right : v.right
  const low=u.low>v.low ? u.low : v.low
  const high=u.high<v.high ? u.high : v.high
  if (left>right || low>high) return false

  const x=a.a.x+a.b.x,y=2n*a.a.y
  const dx=b.a.x+b.b.x-x,dy=2n*b.a.y-y
  const z=dx*dx+dy*dy,rr=a.dx*a.dx,ss=b.dx*b.dx
  if (!z) return rr===ss
  const t=z+rr-ss,k=t<<94n
  const l=left-(x<<95n),r=right-(x<<95n)
  const bottom=low-(y<<95n),top=high-(y<<95n)
  // Every common point has dot product k with the center displacement.
  // The extrema over the rectangle occur at opposite corners.
  if (dx*(dx<0n?r:l)+dy*(dy<0n?top:bottom)>k ||
      dx*(dx<0n?l:r)+dy*(dy<0n?bottom:top)<k) return false

  const disc=4n*rr*z-t*t
  if (disc<0n) return false
  // Check both coordinates of the SAME root. Its offset in the fine
  // lattice is (k*(dx,dy) ± 2^94*sqrt(disc)*(-dy,dx))/z.
  function inside(s:bigint) {
    const p=-dy*s,q=dx*s
    const boxed=radical(dx*k-l*z,p,disc)>=0 && radical(dx*k-r*z,p,disc)<=0 &&
      radical(dy*k-bottom*z,q,disc)>=0 && radical(dy*k-top*z,q,disc)<=0
    if (!boxed || !window) return boxed
    // The fine box may span an axis which neither exact interval
    // reaches. Undo the 2^96 scale on this branch, before taking
    // the union of the old motion and the optional candidate cell.
    const point:Value={a:2n*x*z+dx*t,b:s>0n ? -dy : dy,r:disc,w:4n*z}
    const {motion,site}=window
    if (compare(motion.low,point)<=0 && compare(point,motion.high)<=0) return true
    return !!site && compare(site.cellLow,point)<=0 && compare(point,site.cellHigh)<=0
  }
  const scale=1n<<94n
  return inside(scale) || (disc!==0n && inside(-scale))
}

// Enclose the radical axes of an entire subtree. For doubled centers
// A and B, every common point P satisfies
// (B-A) dot (2P-A-B) = radiusA²-radiusB².
// The second factor uses the fine box scale, 2^95 per doubled unit.
// Independent intervals lose correlation but preserve every equality.
function axisMayReach(a:Source,b:CircleBox,u:Box,v:Box):boolean {
  const min=(x:bigint,y:bigint)=>x<y?x:y
  const max=(x:bigint,y:bigint)=>x>y?x:y
  function term(x:bigint,l:bigint,h:bigint,left:bigint,right:bigint) {
    const p=l-x,q=h-x
    const lo=2n*left-((x+h)<<95n),hi=2n*right-((x+l)<<95n)
    const a=p*lo,b=p*hi,c=q*lo,d=q*hi
    return {low:min(min(a,b),min(c,d)),high:max(max(a,b),max(c,d))}
  }
  const x=term(a.a.x+a.b.x,b.x0,b.x1,max(u.left,v.left),min(u.right,v.right))
  const y=term(2n*a.a.y,b.y0,b.y1,max(u.low,v.low),min(u.high,v.high))
  const rr=a.dx*a.dx
  return x.low+y.low<=((rr-b.r0*b.r0)<<95n) && x.high+y.high>=((rr-b.r1*b.r1)<<95n)
}

function carrierBounds(halves:Half[],ids:number[]):CircleBox {
  const s=halves[ids[0]!]!.source
  let x0=s.a.x+s.b.x,y0=2n*s.a.y,r0=s.dx<0n?-s.dx:s.dx
  let x1=x0,y1=y0,r1=r0
  for (let i=1;i<ids.length;i++) {
    const t=halves[ids[i]!]!.source
    const x=t.a.x+t.b.x,y=2n*t.a.y,r=t.dx<0n?-t.dx:t.dx
    if (x<x0) x0=x
    if (x>x1) x1=x
    if (y<y0) y0=y
    if (y>y1) y1=y
    if (r<r0) r0=r
    if (r>r1) r1=r
  }
  return {x0,x1,y0,y1,r0,r1}
}

type TrimNode={box:Box;first:number} & ({id:number}|{children:[TrimNode,TrimNode];carriers:CircleBox|undefined})

// Dense full circles may carry tiny, disjoint trims. On overflow build
// a fresh index from all halves, never from a partial carrier table.
function trimPairs(halves:Half[],boxes=halves.map(trimBox),filter?:typeof rootInBox):number[][]|undefined {
  const pairs:number[][]=halves.map(()=>[])
  if (halves.length<2) return pairs
  function build(ids:number[]):TrimNode {
    const first=ids[0]!
    if (ids.length===1) return {box:boxes[first]!,first,id:first}
    let box=boxes[first]!,earliest=first
    for (let i=1;i<ids.length;i++) {
      const id=ids[i]!
      box=joined(box,boxes[id]!)
      if (id<earliest) earliest=id
    }
    const horizontal=box.right-box.left>=box.high-box.low
    const key=(b:Box)=>horizontal ? b.left+b.right : b.low+b.high
    ids.sort((i,j)=>{
      const a=key(boxes[i]!),b=key(boxes[j]!)
      return a<b ? -1 : a>b ? 1 : 0
    })
    const mid=ids.length>>1
    const carriers=filter ? carrierBounds(halves,ids) : undefined
    return {box,first:earliest,carriers,children:[build(ids.slice(0,mid)),build(ids.slice(mid))]}
  }
  const root=build(halves.map((_,i)=>i))
  let visits=4194304,remaining=131072
  function visit(i:number,node:TrimNode):boolean {
    if (--visits<0) return false
    if (node.first>=i || !meets(boxes[i]!,node.box)) return true
    if ('children' in node) {
      if (node.carriers && !axisMayReach(halves[i]!.source,node.carriers,boxes[i]!,node.box)) return true
      return visit(i,node.children[0]) && visit(i,node.children[1])
    }
    if (halves[i]!.owner===halves[node.id]!.owner) return true
    if (filter && !filter(halves[i]!.source,halves[node.id]!.source,boxes[i]!,boxes[node.id]!)) return true
    if (--remaining<0) return false
    pairs[i]!.push(node.id)
    return true
  }
  for (const [i,row] of pairs.entries()) {
    if (!visit(i,root)) return
    row.sort((a,b)=>a-b)
  }
  return pairs
}

type CircleForm={x:bigint;y:bigint;z:bigint;source:Source}
type Pencil={a:CircleForm;b?:CircleForm}

// Circle equations have the same quadratic term in doubled coordinates.
// Collinear coefficient triples therefore define one circle pencil.
// Keep either a single form or two distinct representatives of its line.
// A missing summary means that no joint exclusion follows.
function joinPencils(left:Pencil|undefined,right:Pencil|undefined):Pencil|undefined {
  if (!left || !right) return
  const a=left.a
  let b=left.b
  for (const s of [right.a,right.b]) {
    if (!s) continue
    const x=s.x-a.x,y=s.y-a.y,z=s.z-a.z
    if (!x && !y && !z) continue
    if (!b) { b=s; continue }
    const u=b.x-a.x,v=b.y-a.y,w=b.z-a.z
    if (u*y!==v*x || u*z!==w*x || v*z!==w*y) return
  }
  return b ? {a,b} : {a}
}

function pencilIndex(halves:Half[],ids:number[]) {
  const seen=new Map<string,AngularCuts>()
  const tree:(Pencil|undefined)[]=new Array(2*ids.length),queries:Pencil[]=[]
  for (const [k,i] of ids.entries()) {
    const {source,owner}=halves[i]!
    const x=source.a.x+source.b.x,y=2n*source.a.y
    const z=x*x+y*y-source.dx*source.dx
    // Coincident carriers have infinitely many common points. Only
    // collapse these when the existing same-owner rule already applies.
    const key=x.toString(16)+','+y.toString(16)+','+z.toString(16)
    if (seen.has(key) && seen.get(key)!==owner) return
    seen.set(key,owner)
    const leaf={a:{x,y,z,source}}
    tree[ids.length+k]=leaf
    queries[i]=leaf
  }
  for (let k=ids.length-1;k>0;k--) tree[k]=joinPencils(tree[2*k],tree[2*k+1])
  return {tree,queries}
}

// Keep interleaved pencils in separate subtrees when their closed
// vertical projections are disjoint. Within each band retain the
// original horizontal order, including ties. Only the leaf order moves.
function bandOrder(ids:number[],boxes:Box[]):number[]|undefined {
  const byLow=ids.slice().sort((i,j)=>{
    const a=boxes[i]!.low,b=boxes[j]!.low
    return a<b ? -1 : a>b ? 1 : 0
  })
  const band:number[]=[]
  let high:bigint|undefined,group=-1
  for (const i of byLow) {
    const b=boxes[i]!
    if (high===undefined || b.low>high) group++
    if (high===undefined || b.high>high) high=b.high
    band[i]=group
  }
  // A stable sort changes the permutation iff it contains an inversion.
  for (let k=1;k<ids.length;k++) {
    if (band[ids[k-1]!]!>band[ids[k]!]!) return ids.slice().sort((i,j)=>band[i]!-band[j]!)
  }
}

// A stationary root still belongs to the arrangement. It does not create
// a rank clause unless at least one motion can reach it. Query both
// directions, including axis enclosures and cells not yet selected.
function motionPairs(halves:Half[],boxes:Box[],exact=false,original=false):number[][]|undefined {
  const rows=halves.map(()=>new Set<number>())
  if (halves.length<2) return rows.map(()=>[])
  const horizontal=halves.map((_,i)=>i)
  const center=(b:Box)=>b.left+b.right
  horizontal.sort((i,j)=>{
    const a=center(boxes[i]!),b=center(boxes[j]!)
    return a<b ? -1 : a>b ? 1 : 0
  })
  const reordered=exact && !original ? bandOrder(horizontal,boxes) : undefined
  const ids=reordered??horizontal
  const size=ids.length,tree:Box[]=new Array(size*2)
  for (const [k,i] of ids.entries()) tree[size+k]=boxes[i]!
  for (let k=size-1;k>0;k--) tree[k]=joined(tree[2*k]!,tree[2*k+1]!)
  const pencils=exact ? pencilIndex(halves,ids) : undefined
  let visits=4194304,remaining=131072
  function visit(i:number,window:Box,k:number,bounds:MotionWindow|undefined):boolean {
    if (--visits<0) return false
    if (!meets(window,tree[k]!)) return true
    if (k<size) {
      // Include the querying circle in the proof. Every distinct pair
      // in this pencil has the same roots, even for a tangent or a
      // concentric family. A possible hit still needs both child walks.
      const group=pencils && joinPencils(pencils.tree[k],pencils.queries[i])
      if (group && (!group.b || !rootInBox(group.a.source,group.b.source,window,tree[k]!,bounds))) return true
      return visit(i,window,2*k,bounds) && visit(i,window,2*k+1,bounds)
    }
    const j=ids[k-size]!,a=halves[i]!,b=halves[j]!
    if (a.owner===b.owner) return true
    const row=rows[Math.max(i,j)]!,col=Math.min(i,j)
    if (row.has(col) || !rootInBox(a.source,b.source,window,boxes[j]!,bounds)) return true
    if (--remaining<0) return false
    row.add(col)
    return true
  }
  for (const [i,h] of halves.entries()) {
    const box=boxes[i]!
    for (const p of h.tips) {
      const e=h.owner.motionBounds(p)
      if (!e) continue
      let left=scaledRange(e.low).left,right=scaledRange(e.high).right
      const site=e.axis===undefined ? h.owner.rankedSite(p) : undefined
      if (site) {
        const lo=scaledRange(site.cellLow).left,hi=scaledRange(site.cellHigh).right
        if (lo<left) left=lo
        if (hi>right) right=hi
      }
      if (left<box.left) left=box.left
      if (right>box.right) right=box.right
      if (left<=right && !visit(i,{left,right,low:box.low,high:box.high},1,exact ? {motion:e,site} : undefined)) {
        // A different tree can cost more visits. Discard all partial
        // rows and allow the original layout its full budget once.
        // Pair capacity is independent of layout and cannot be retried.
        if (visits<0 && reordered) return motionPairs(halves,boxes,exact,true)
        return
      }
    }
  }
  return rows.map(row=>[...row].sort((a,b)=>a-b))
}

// Motion on a carrier can affect another support only at its roots.
// The initial pass is a hint, never an exemption from the final replay.
function selectTips(halves:Half[],query:ReturnType<typeof fixedIndex>,pairs:number[][]) {
  const chosen=new Set<Point>()
  let remaining=262144,hits=262144
  const indices=halves.map(h=>{
    const entries:(Span & {p:Point})[]=[]
    for (const p of h.tips) {
      const e=h.owner.motionBounds(p)
      if (e && e.axis===undefined) entries.push({p,low:e.low,high:e.high})
    }
    return intervalIndex(entries)
  })
  function mark(i:number,x:Value) {
    for (const e of indices[i]!.hits(x)) {
      if (--hits<0) return false
      chosen.add(e.p)
    }
    return true
  }
  for (let i=0;i<halves.length;i++) {
    const h=halves[i]!
    if (!query(h.fixedBox??h.source.box,s=>{
      if (--remaining<0) return false
      for (const p of intersections(h.source,s)??[at(s.a),at(s.b)]) {
        if (covers(h.source,p) && covers(s,p) && !mark(i,X(p))) return false
      }
      return true
    })) return
    for (const j of pairs[i]!) {
      const g=halves[j]!
      if (--remaining<0) return
      const roots=intersections(h.source,g.source)
      if (!roots) return
      for (const p of roots) {
        if (!covers(h.source,p) || !covers(g.source,p)) continue
        if (!mark(i,X(p)) || !mark(j,X(p))) return
      }
    }
  }
  return chosen
}

// A seed may need an unblocked neighbour to move out of the way.
// Saturate original joint classes and both facing cell frontiers before
// constructing any rank row. Each interned point enters the queue once.
function expandTips(owner:AngularCuts,points:Point[],selected:Set<Point>,prior:number,bits:number) {
  const queue:number[]=[],classes=new Map<symbol,number[]>(),sites=new Map<Point,Site>()
  for (const [i,p] of points.entries()) {
    if (selected.has(p)) queue.push(i)
    const id=owner.motionBounds(p)?.joint
    if (id===undefined) continue
    const members=classes.get(id)
    if (members) members.push(i)
    else classes.set(id,[i])
  }
  function admit(i:number) {
    const p=points[i]!
    if (!selected.has(p)) { selected.add(p); queue.push(i) }
  }
  for (let k=0;k<queue.length;k++) {
    const i=queue[k]!,p=points[i]!
    if ((prior+sites.size+1)*bits>262144) return
    const site=owner.rankedSite(p)
    if (!site) return
    sites.set(p,site)
    const id=owner.motionBounds(p)?.joint
    if (id!==undefined && classes.has(id)) {
      for (const j of classes.get(id)!) admit(j)
      classes.delete(id)
    }
    for (const j of [i-1,i+1]) {
      const t=points[j]
      if (!t || selected.has(t)) continue
      const bound=owner.motionBounds(t)
      if (!bound || bound.axis!==undefined) continue
      if (j<i ? compare(bound.low,site.cellHigh)<=0 : compare(bound.high,site.cellLow)>=0) admit(j)
    }
  }
  return sites
}

function indexWindows(h:Half,slots:Map<Point,Moving>) {
  const bounds=(p:Point)=>slots.get(p)?.site??h.owner.motionBounds(p)
  const ranges=intervalIndex(h.ranges.map(([a,b])=>({
    low:bounds(a)?.low??X(a),high:bounds(b)?.high??X(b)
  })))
  const labels:(Span & {p:Point})[]=[]
  for (const p of h.tips) {
    const site=slots.get(p)?.site
    const e=h.owner.motionBounds(p)
    if (site) labels.push({p,low:site.cellLow,high:site.cellHigh})
    else if (e) labels.push({p,low:e.low,high:e.high})
  }
  const tips=intervalIndex(labels)
  h.occupied=ranges.contains
  h.near=x=>tips.hits(x).map(t=>t.p)
}

// Both passes use the same immutable source boxes. Cache only complete
// scans, locally to this island. The first pass charges one remaining
// candidate per saved reference. A failed callback never seals a prefix.
function replayFixed(scan:ReturnType<typeof fixedIndex>):ReturnType<typeof fixedIndex> {
  const saved=new Map<Box,Source[]>()
  return (box,accept)=>{
    const known=saved.get(box)
    if (known) return known.every(s=>accept(s))
    const list:Source[]=[]
    if (!scan(box,s=>{
      if (!accept(s)) return false
      list.push(s)
      return true
    })) return false
    saved.set(box,list)
    return true
  }
}

// The fixed index uses the original lattice. Arithmetic right shift
// rounds toward minus infinity, including at negative coordinates.
function unscaleBox(b:Box):Box {
  return {left:b.left>>96n,right:-((-b.right)>>96n),low:b.low>>96n,high:-((-b.high)>>96n)}
}

function recoverIsland(halves:Half[],scan:ReturnType<typeof fixedIndex>,bits:number,fixedCount:number):boolean {
  const query=replayFixed(scan)
  const full=sparsePairs(halves)
  // Charge two units per half pair and one for each possible fixed
  // candidate. Use tighter boxes only when this bound can exceed budget.
  const tightenFixed=fixedCount>0 && (!full ||
    halves.length*fixedCount+2*full.reduce((n,row)=>n+row.length,0)>262144)
  const boxes=!full || tightenFixed ? halves.map(trimBox) : undefined
  if (tightenFixed && boxes) for (const [i,h] of halves.entries()) h.fixedBox=unscaleBox(boxes[i]!)
  const pairs=full??trimPairs(halves,boxes,rootInBox)??(boxes && motionPairs(halves,boxes,true))
  if (!pairs) return false
  const selected=selectTips(halves,query,pairs)
  if (!selected) return false
  const slots=new Map<Point,Moving>(),rows:{lo:RankTest;hi:RankTest}[]=[],chains:number[][]=[]
  const order:{owner:AngularCuts;points:Point[]}[]=[]
  const clauses:RankClause[]=[]
  const D=1n<<BigInt(bits)
  for (const {owner,tips} of halves) {
    // The initial family has certified strict x order. Preserve the
    // interned identities and the positions in every shared cut table.
    const points=[...tips].sort((a,b)=>compare(X(b),X(a)))
    order.push({owner,points})
    const sites=expandTips(owner,points,selected,slots.size,bits)
    if (!sites) return false
    const groups=new Map<number,{ids:number[];joint:symbol;lastHigh:bigint}>()
    for (const [k,p] of points.entries()) {
      const e=owner.motionBounds(p)
      if (!e || e.axis!==undefined || !selected.has(p)) continue
      const site=sites.get(p)
      if (!site || slots.has(p)) return false
      let group=groups.get(site.q)
      // lo and hi use a common denominator 2^bits. A strict gap proves
      // the adjacent inequality for all admissible choices. Touching
      // closed cells must keep it. Keep the full joint order audit too.
      if (!group || group.lastHigh<site.lo) {
        group={ids:[],joint:group?.joint??Symbol(),lastHigh:site.hi}
        groups.set(site.q,group)
        chains.push(group.ids)
      } else group.lastHigh=site.hi
      const id=rows.length
      slots.set(p,{id,site,joint:group.joint})
      // A retained neighbour keeps its full original motion interval.
      // A point alone would not bound the entire displacement.
      const frontier=(tip:Point|undefined,previous:boolean)=>{
        if (!tip) return
        const bound=owner.motionBounds(tip)
        if (!bound) return X(tip)
        if (bound.axis!==undefined || !selected.has(tip)) return previous ? bound.low : bound.high
      }
      const before=frontier(points[k-1],true),after=frontier(points[k+1],false)
      if ((before && compare(site.high,before)>=0) || (after && compare(site.low,after)<=0)) return false
      rows.push({
        lo:(n,d)=>n*D>=site.lo*d && (!before || compare(site.x(n,d),before)<0),
        hi:(n,d)=>n*D<=site.hi*d && (!after || compare(site.x(n,d),after)>0)
      })
      group.ids.push(id)
    }
  }
  for (const h of halves) indexWindows(h,slots)
  // Uncertain coverage is conservative. If a fixed axis hull hits a
  // root, it cannot clear that root in this particular proposal.
  function contact(h:Half,x:Value):Contact {
    const clear:(Term|false)[]=[]
    for (const p of h.near!(x)) {
      const m=slots.get(p)
      if (!m) {
        const e=h.owner.motionBounds(p)
        if (e && compare(e.low,x)<=0 && compare(e.high,x)>=0) clear.push(false)
        continue
      }
      const {id,site}=m
      if (compare(site.cellLow,x)>0 || compare(site.cellHigh,x)<0) continue
      if (compare(site.high,x)<0) clear.push([id,'ge',(n,d)=>compare(site.x(n,d),x)<0])
      else if (compare(site.low,x)>0) clear.push([id,'le',(n,d)=>compare(site.x(n,d),x)>0])
      else clear.push(false)
    }
    const covered=h.occupied!(x)
    return {covered,clear}
  }
  function force(c:Contact) {
    for (const term of c.clear) {
      if (!term || clauses.length>=16384) return false
      clauses.push([term])
    }
    return true
  }
  function pair(a:Contact,b:Contact) {
    if (a.covered && !force(b)) return false
    if (b.covered && !force(a)) return false
    if (!a.covered && !b.covered) for (const u of a.clear) for (const v of b.clear) {
      if (clauses.length>=16384) return false
      if (u) clauses.push(v ? [u,v] : [u])
      else if (v) clauses.push([v])
      else return false
    }
    return true
  }
  // Each indexed candidate incurs one query per incident half.
  let work=262144
  for (const [i,h] of halves.entries()) {
    const cuts=new Map<number,{x:Value;term:Term}>()
    if (!query(h.fixedBox??h.source.box,s=>{
      work--
      if (work<0) return false
      for (const p of intersections(h.source,s)??[at(s.a),at(s.b)]) {
        if (!covers(h.source,p) || !covers(s,p)) continue
        const x=X(p)
        if (!tighten(cuts,contact(h,x),x)) return false
      }
      return true
    })) return false
    if (!force({covered:true,clear:[...cuts.values()].map(v=>v.term)})) return false
    for (const j of pairs[i]!) {
      const g=halves[j]!
      work-=2
      if (work<0) return false
      const roots=intersections(h.source,g.source)
      if (!roots) return false
      for (const p of roots) {
        if (covers(h.source,p) && covers(g.source,p) && !pair(contact(h,X(p)),contact(g,X(p)))) return false
      }
    }
  }
  const chosen=solveContactRanks({D,rows,chains,clauses})
  if (!chosen || chosen.length!==rows.length) return false
  for (const {id,site,joint} of slots.values()) {
    const [n,d]=chosen[id]!
    if (!site.place(n,d,joint)) return false
  }
  for (const {owner,points} of order) for (let i=1;i<points.length;i++) {
    if (owner.order(points[i]!,points[i-1]!)>=0) return false
  }
  return true
}
