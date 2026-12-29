import { branchContact } from './network-contact.js'
import { between, compare, covers, radical, sign } from './network-order.js'
import { type Piece, type Point, type Value } from './arc-certificate.js'
import { KJValidationError } from '../errors.js'

type Atom={a:number;b:number;source:Piece}
type Parameter=(source:Piece,p:Point)=>Value
type Event={point:Point;starts:Branch[];ends:Branch[];vertical?:Event}
type Branch={s:Piece;below:number;side:bigint;left:Value;right:Value;lo?:Point;hi?:Point;height?:Value;column?:number}
const X=(p:Point):Value=>({a:p.x,b:p.u,r:p.r,w:p.w})
const Y=(p:Point):Value=>({a:p.y,b:p.v,r:p.r,w:p.w})

function fail(reason:string):never {
  throw new KJValidationError('Network sweep audit: '+reason,{status:'refused',code:'validation_failed',reason})
}

// Sign of the implicit circle equation or signed line distance. All
// coordinates of a single event use one common quadratic extension.
function implicit(s:Piece,p:Point) {
  const c=s.circle
  if (!c) return radical(s.dx*(p.y-p.w*s.a.y)-s.dy*(p.x-p.w*s.a.x),s.dx*p.v-s.dy*p.u,p.r)
  const x=c.w*p.x-c.x*p.w,y=c.w*p.y-c.y*p.w
  return radical(x*x+y*y+c.w*c.w*(p.u*p.u+p.v*p.v)*p.r-c.rr*p.w*p.w,
    2n*c.w*(x*p.u+y*p.v),p.r)
}

export function onSweepSource(s:Piece,p:Point) {
  return !implicit(s,p) && covers(s,p)
}

// Compare a point with a continuing branch at the same x. First choose
// the correct half of the circle, then use the power of the point.
// This avoids taking a nested square root at a quadratic event x.
function relative(p:Point,b:Branch) {
  const c=b.s.circle
  if (!c) return sign(b.s.dx)*implicit(b.s,p)
  const h=radical(c.w*p.y-c.y*p.w,c.w*p.v,p.r)
  const k=sign(b.side)
  return h===k ? k*implicit(b.s,p) : -k
}

// AVL tree. Its keys are geometric branches. During a batch, queries
// use the same rational section, strictly inside the relevant slab.
type Node={b:Branch;left?:Node|undefined;right?:Node|undefined;depth:number}
const depth=(n?:Node)=>n?.depth??0
function update(n:Node) {
  n.depth=1+Math.max(depth(n.left),depth(n.right))
  return n
}
function rotate(n:Node,right:boolean) {
  const side=right?'left':'right',other=right?'right':'left'
  const m=n[side]!
  n[side]=m[other]
  m[other]=update(n)
  return update(m)
}
function balance(n:Node) {
  const d=depth(n.left)-depth(n.right)
  if (Math.abs(d)<2) return update(n)
  const left=d>0,side=left?'left':'right',child=n[side]!
  if (left ? depth(child.left)<depth(child.right) : depth(child.right)<depth(child.left))
    n[side]=rotate(child,!left)
  return rotate(n,left)
}

function event(point:Point):Event {
  return {point,starts:[],ends:[]}
}
function prepare(points:Point[],atoms:Atom[],param:Parameter) {
  const events=points.map(p=>event(p))
  let branches=0,verticals=0
  function add(a:Event,b:Event,s:Piece,id:number) {
    const diff=compare(X(a.point),X(b.point))
    if (!diff) {
      if (s.circle) fail('non-monotone circular branch')
      if (compare(Y(a.point),Y(b.point))>0) [a,b]=[b,a]
      if (a.vertical || a===b) fail('duplicate vertical interval')
      a.vertical=b
      verticals++
      return
    }
    // CCW traversal has negative x derivative on the upper semicircle.
    const side=BigInt(diff*sign(s.m))
    const [lo,hi]=diff<0?[a,b]:[b,a]
    const branch:Branch={s,below:2*id+Number(diff<0),side,left:X(lo.point),right:X(hi.point)}
    lo.starts.push(branch)
    hi.ends.push(branch)
    branches++
  }
  for (const [id,{a,b,source:s}] of atoms.entries()) {
    let start=events[a]!
    const end=events[b]!,c=s.circle
    if (c) {
      const l=param(s,start.point),r=param(s,end.point)
      const cuts:{t:Value;v:Event}[]=[]
      for (const u of [-1n,1n]) {
        const p={x:c.x,y:c.y,u,v:0n,w:c.w,r:c.rr}
        if (!covers(s,p)) continue
        const t=param(s,p)
        if (compare(l,t)<0 && compare(t,r)<0) cuts.push({t,v:event(p)})
      }
      for (const {v} of cuts.sort((a,b)=>compare(a.t,b.t))) {
        events.push(v)
        add(start,v,s,id)
        start=v
      }
    }
    add(start,end,s,id)
  }
  events.sort((a,b)=>compare(X(a.point),X(b.point))||compare(Y(a.point),Y(b.point)))
  return {events,branches,verticals}
}

// Signed number of monotone legs. Positive means the first leg goes
// left. This uses endpoint radii only, independent of covers and param.
function projection(a:Point,b:Point,s:Piece) {
  const c=s.circle
  if (!c) return -sign(s.dx)
  const d=sign(s.m)
  function half(p:Point,depart:boolean) {
    const y=radical(c!.w*p.y-c!.y*p.w,c!.w*p.v,p.r)
    if (y) return d*y
    const x=radical(c!.w*p.x-c!.x*p.w,c!.w*p.u,p.r)
    return depart ? x : -x
  }
  const first=half(a,true),last=half(b,false)
  if (first!==last) return 2*first
  // On one half the endpoints either move directly in the expected
  // direction or the directed arc returns to that half via both poles.
  const order=compare(X(a),X(b))
  if (!order) fail('coincident arc endpoints')
  return order===first ? first : 3*first
}

// Match the actual event table to every directed atom before an omitted
// branch could hide a contact. Neither counts nor one-sided incidence
// alone certify a partition. Each slot must be realized exactly once.
function checkEvents(points:Point[],atoms:Atom[],events:Event[],branches:number,verticals:number) {
  const byPoint=new Map<Point,Event>(),vertical=new Set<Event>()
  let previous:Point|undefined
  for (const e of events) {
    const p=e.point
    if (previous) {
      const k=compare(X(previous),X(p)) || compare(Y(previous),Y(p))
      if (!k) fail('unrepresented extremum contact')
      if (k>0) fail('unordered sweep events')
    }
    previous=p
    byPoint.set(p,e)
    if (e.vertical) vertical.add(e)
  }
  for (const p of points) if (!byPoint.has(p)) fail('missing vertex event')
  if (vertical.size!==verticals) fail('incorrect vertical count')
  const pattern=new Int8Array(atoms.length),remaining=new Uint8Array(atoms.length)
  let expected=0,turns=0
  for (const [id,atom] of atoms.entries()) {
    const a=points[atom.a]!,b=points[atom.b]!,code=projection(a,b,atom.source)
    if (!code) {
      const k=compare(Y(a),Y(b)),lo=byPoint.get(k<0?a:b)!,hi=byPoint.get(k<0?b:a)!
      if (!k || compare(X(a),X(b)) || !vertical.delete(lo) || lo.vertical!==hi)
        fail('incorrect vertical events')
      continue
    }
    const n=Math.abs(code)
    pattern[id]=code
    remaining[id]=(1<<n)-1
    expected+=n
    turns+=n-1
  }
  if (vertical.size || expected!==branches || events.length!==points.length+turns)
    fail('incomplete event inventory')
  // Reserve every real vertex. Each interior pole must consume one
  // different event, even when its coordinates match a real vertex.
  for (const p of points) if (!byPoint.delete(p)) fail('repeated vertex event')
  function column(v:Value,p:Point) {
    return v.a===p.x && v.b===p.u && v.r===p.r && v.w===p.w
  }
  function pole(p:Point,s:Piece,side:number) {
    const c=s.circle
    return c && p.x===c.x && p.y===c.y && p.w===c.w && p.r===c.rr && p.u===BigInt(side) && p.v===0n
  }
  const active=new Map<Branch,Point>()
  for (const {point:p,starts,ends} of events) {
    for (const b of ends) {
      const lo=active.get(b)
      if (!lo || !column(b.right,p) || compare(X(lo),X(p))>=0) fail('unpaired sweep end')
      active.delete(b)
      const id=b.below>>1,atom=atoms[id]
      if (!atom || !Number.isInteger(b.below) || b.below<0 || b.below>=2*atoms.length ||
          atom.source!==b.s || !pattern[id]) fail('incorrect event source')
      const right=!!(b.below&1),a=right?lo:p,z=right?p:lo
      const code=pattern[id]!,last=Math.abs(code)-1
      const i=a===points[atom.a] ? 0 : z===points[atom.b] ? last : 1
      const dir=right?-1:1
      if (!(remaining[id]!&(1<<i)) || dir!==(i===1?-1:1)*Math.sign(code) ||
          b.side!==BigInt(dir*sign(b.s.m)) ||
          (i===0 ? a!==points[atom.a] : !pole(a,b.s,dir)) ||
          (i===last ? z!==points[atom.b] : !pole(z,b.s,-dir)))
        fail('incorrect directed sweep leg')
      if (i!==last && !byPoint.delete(z)) fail('reused turning event')
      remaining[id]=remaining[id]!^(1<<i)
      b.lo=lo
      b.hi=p
    }
    for (const b of starts) {
      if (active.has(b) || !column(b.left,p) || b.column!==undefined || b.height!==undefined)
        fail('invalid sweep start')
      active.set(b,p)
    }
  }
  if (byPoint.size) fail('unused turning event')
  if (active.size || remaining.some(Boolean)) fail('missing sweep leg')
}

function branchHeight(b:Branch,q:{x:bigint;d:bigint},column:number) {
  if (b.column===column) return b.height!
  const {s,side}=b,c=s.circle,{x,d}=q
  if (c) {
    const r=c.rr*d*d-(c.w*x-c.x*d)**2n
    if (r<=0n) fail('section outside circular branch')
    b.height={a:c.y*d,b:side,r,w:c.w*d}
  } else {
    const k=s.dx>0n?1n:-1n
    b.height={a:k*(s.a.y*d*s.dx+(x-s.a.x*d)*s.dy),b:0n,r:0n,w:k*d*s.dx}
  }
  b.column=column
  return b.height
}

// On a graph y(x), let t = -y' / sqrt(1+y'^2). This is affine in x
// for lines and semicircles. Return its numerator at p and the squared
// denominator (omitting the common positive factor p.w).
function normalX(b:Branch,p:Point) {
  const s=b.s,c=s.circle
  if (c) return {a:b.side*(c.w*p.x-c.x*p.w),u:b.side*c.w*p.u,d:c.rr}
  return {a:(s.dx>0n?-s.dy:s.dy)*p.w,u:0n,d:s.dx*s.dx+s.dy*s.dy}
}

// Sign of (upper - lower)' in the open interval. At the endpoints
// use the continuous affine normal difference, even at shared poles.
// Compare signs before squaring the two normalized magnitudes.
function derivative(a:Branch,b:Branch,p:Point) {
  const l=normalX(a,p),h=normalX(b,p),r=p.r
  const i=radical(l.a,l.u,r),j=radical(h.a,h.u,r)
  if (i!==j) return i-j
  if (!i) return 0
  return i*radical((l.a*l.a+l.u*l.u*r)*h.d-(h.a*h.a+h.u*h.u*r)*l.d,
    2n*(l.a*l.u*h.d-h.a*h.u*l.d),r)
}

// At an interior minimum the two branches have a common upward
// normal. Test the signed clearance there without constructing a root.
function positiveMinimum(a:Branch,b:Branch) {
  const c=a.s.circle,h=b.s.circle
  if (c && h) {
    const x=h.x*c.w-c.x*h.w,y=h.y*c.w-c.y*h.w
    const k=c.rr*h.w*h.w,l=h.rr*c.w*c.w
    // S = side(a) R(a) - side(b) R(b), in the common scale.
    const s=sign(a.side)*(a.side!==b.side?1:sign(k-l))
    if (sign(y)!==s) return sign(y)>s
    return s*radical(x*x+y*y-k-l,2n*a.side*b.side,k*l)>0
  }
  const line=c?b.s:a.s,circle=c??h!
  const x=circle.x-line.a.x*circle.w,y=circle.y-line.a.y*circle.w
  const d=(line.dx*y-line.dy*x)*(line.dx>0n?1n:-1n)*(c?-1n:1n)
  return d>0n && d*d>circle.rr*(line.dx*line.dx+line.dy*line.dy)
}

// A second test for silent root omissions. Both branches are active
// at a common probe, with a below b. Boundary equality is legal here.
// Endpoints lying on the other branch are checked at the event column.
function checkGap(a:Branch,b:Branch) {
  const l=compare(a.left,b.left),r=compare(a.right,b.right)
  const lo=l>0?a.lo!:b.lo!,hi=r<0?a.hi!:b.hi!
  const start=l ? (l>0?-relative(lo,b):relative(lo,a)) : compare(Y(b.lo!),Y(a.lo!))
  const end=r ? (r<0?-relative(hi,b):relative(hi,a)) : compare(Y(b.hi!),Y(a.hi!))
  if (start<0 || end<0) fail('inverted branch clearance')
  if (a.side<=0n && b.side>=0n) {
    // Concave gap. Only two straight lines can agree throughout.
    if (!a.side && !b.side && !start && !end) fail('zero branch clearance')
    return
  }
  const left=derivative(a,b,lo),right=derivative(a,b,hi)
  if (!left && !right && !start) fail('zero branch clearance')
  if (left<0 && right>0 && !positiveMinimum(a,b)) fail('nonpositive interior clearance')
}

type Witnesses={
  component:readonly number[]
  missing:Set<number>
  accept:(id:number,below:number,neighbor?:number)=>void
}

export function checkSweep(points:Point[],atoms:Atom[],param:Parameter,witness?:Witnesses) {
  const {events,branches,verticals}=prepare(points,atoms,param)
  checkEvents(points,atoms,events,branches,verticals)
  let root:Node|undefined,probe:{x:bigint;d:bigint}|undefined,columns=0,slab=0,branchPairs=0
  function order(a:Branch,b:Branch) {
    if (a===b) return 0
    const k=compare(branchHeight(a,probe!,slab),branchHeight(b,probe!,slab))
    if (!k) fail('unresolved contact in open slab')
    return k
  }
  function interior(b:Branch,p:Point) {
    if (compare(b.left,X(p))>=0 || compare(X(p),b.right)>=0) return false
    const c=b.s.circle
    return !c || radical(c.w*p.y-c.y*p.w,c.w*p.v,p.r)===sign(b.side)
  }
  function adjacent(a?:Branch,b?:Branch) {
    if (!a || !b) return
    branchPairs++
    const roots=branchContact(a.s,b.s)
    if (!roots) {
      // Both active at the same probe, so the open projections overlap.
      if (a.side===b.side) fail('overlapping atomic branches')
    } else {
      for (const p of roots) if (interior(a,p) && interior(b,p))
        fail('unsplit interior contact')
    }
    checkGap(a,b)
  }
  // Certify each witness gap against a second representation of the
  // active order. This list never searches the AVL tree or follows its
  // rotations. A splice must split one actual gap or rejoin two of them.
  function witnessLinks() {
    type Key=Branch|undefined
    const next=new Map<Key,Key>(),prev=new Map<Key,Key>()
    let inserted=0,removed=0
    function link(a:Key,b:Key) {
      next.set(a,b)
      prev.set(b,a)
    }
    link(undefined,undefined)
    function requireGap(a:Key,b:Key) {
      if (!next.has(a) || !prev.has(b) || next.get(a)!==b || prev.get(b)!==a)
        fail('broken active gap')
    }
    function add(b:Branch,lo:Key,hi:Key) {
      requireGap(lo,hi)
      if (prev.has(b) || next.has(b) || (lo && order(lo,b)>=0) || (hi && order(b,hi)>=0))
        fail('invalid gap insertion')
      inserted++
      link(lo,b)
      link(b,hi)
    }
    function drop(b:Branch,lo:Key,hi:Key) {
      requireGap(lo,b)
      requireGap(b,hi)
      removed++
      prev.delete(b)
      next.delete(b)
      link(lo,hi)
    }
    function check(b:Branch,lower:Key,side:number|undefined) {
      requireGap(lower,b)
      if (side!==(lower ? lower.below^1 : undefined)) fail('incorrect gap side')
    }
    function finish() {
      requireGap(undefined,undefined)
      if (inserted!==branches || removed!==branches || prev.size!==1 || next.size!==1) fail('unfinished active gaps')
    }
    return {add,drop,check,finish}
  }
  const links=witness ? witnessLinks() : undefined
  function insert(n:Node|undefined,b:Branch,lo?:Branch,hi?:Branch):Node {
    if (!n) {
      links?.add(b,lo,hi)
      adjacent(lo,b)
      adjacent(b,hi)
      return {b,depth:1}
    }
    if (order(b,n.b)<0) n.left=insert(n.left,b,lo,n.b)
    else n.right=insert(n.right,b,n.b,hi)
    return balance(n)
  }
  function removeFirst(n:Node):Node|undefined {
    if (!n.left) return n.right
    n.left=removeFirst(n.left)
    return balance(n)
  }
  function erase(n:Node|undefined,b:Branch,lo?:Branch,hi?:Branch):Node|undefined {
    if (!n) fail('missing sweep branch')
    const k=order(b,n.b)
    if (k<0) n.left=erase(n.left,b,lo,n.b)
    else if (k>0) n.right=erase(n.right,b,n.b,hi)
    else {
      let left=n.left,right=n.right
      while (left?.right) left=left.right
      while (right?.left) right=right.left
      links?.drop(b,left?.b??lo,right?.b??hi)
      adjacent(left?.b??lo,right?.b??hi)
      if (!left) return n.right
      if (!right) return n.left
      n.b=right.b
      n.right=removeFirst(n.right!)
    }
    return balance(n)
  }
  function inspect(v:Event,next?:Event) {
    // The vertical upper endpoint must be the next event, so neither
    // a real vertex nor a virtual extremum lies strictly in its interior.
    if (v.vertical && next!==v.vertical) fail('unsplit vertical interval')
    let n=root,above:Branch|undefined
    while (n) {
      const d=relative(v.point,n.b)
      if (!d) fail('unsplit endpoint contact')
      if (d<0) { above=n.b; n=n.left }
      else n=n.right
    }
    if (v.vertical && above && relative(v.vertical.point,above)>=0) fail('unsplit vertical crossing')
  }
  function predecessor(b:Branch) {
    let n=root,lo:Branch|undefined
    while (n) {
      const k=order(b,n.b)
      if (k<0) n=n.left
      else if (k>0) { lo=n.b; n=n.right }
      else {
        if (n.left) {
          n=n.left
          while (n.right) n=n.right
          return n.b
        }
        return lo
      }
    }
    fail('missing witness branch')
  }
  const first=new Map<number,Branch>()
  for (let i=0;i<events.length;) {
    const x=X(events[i]!.point)
    let j=i+1
    while (j<events.length && !compare(x,X(events[j]!.point))) {
      if (!compare(Y(events[j-1]!.point),Y(events[j]!.point))) fail('unrepresented extremum contact')
      j++
    }
    // Survivors are in strict order at the event and throughout the
    // next slab because every new adjacency is checked on its full domain.
    for (let k=i;k<j;k++) for (const b of events[k]!.ends) root=erase(root,b)
    for (let k=i;k<j;k++) inspect(events[k]!,events[k+1])
    columns++
    // A column with only deletions or verticals keeps the last valid
    // comparison section. Every survivor also crossed that section.
    let fresh=false
    for (let k=i;k<j;k++) for (const b of events[k]!.starts) {
      if (!fresh) {
        fresh=true
        slab++
        if (j===events.length) fail('missing right slab')
        probe=between(x,X(events[j]!.point))
        if (!probe) fail('empty right slab')
      }
      root=insert(root,b)
      if (witness) {
        const id=witness.component[atoms[b.below>>1]!.a]!
        const prior=first.get(id)
        if (witness.missing.has(id) && (!prior || order(b,prior)<0)) first.set(id,b)
      }
    }
    // Each unseen component starts in this slab. Only after *all*
    // insertions is the gap below its lowest hit known to be empty.
    if (witness) {
      for (const [id,b] of first) {
        const prev=predecessor(b)
        const side=prev ? prev.below^1 : undefined
        links!.check(b,prev,side)
        witness.accept(id,b.below,side)
        witness.missing.delete(id)
      }
      first.clear()
    }
    i=j
  }
  links?.finish()
  if (root || branchPairs>3*branches) fail('incomplete sweep')
  return {branchPairs,branches,verticals,columns}
}
