// Independent closed-form oracle for a dense, non-concurrent circle family.
// No SDK geometry or numeric proximity tests. All coordinates are small
// integers or signed square roots of integers with an optional x shift.
import assert from 'node:assert/strict'

const ring=rows=>Array.isArray(rows)?{
  closed:true,vertices:rows.map(([x,y,bulge])=>({point:[x,y,0],bulge}))
}:rows
export const denseCircleInput=({request:q})=>({
  operation:q.operation,
  operands:q.operands.map(o=>({...o,contours:o.contours.map(ring)})),
})

// i-th center (2i,0), radius R=2n+1. Every distinct pair i<j meets
// transversely at (i+j, +/-sqrt(R²-(i-j)²)). There is no third circle
// through either point. No vertex is shared between unrelated pairs.
export function denseCircleCase(n,mode='parity',pairs=0,satellite=false) {
  assert.ok(Number.isInteger(n)&&n>=2&&n<=257)
  assert.ok(Number.isInteger(pairs)&&pairs>=0&&pairs<=n)
  assert.ok(['parity','alternating','envelope','clip'].includes(mode))
  const clip=mode==='clip', radius=2*n+1
  assert.ok(!clip||!satellite)
  const disk=(x,clockwise)=>({center:[x,0,0],radius,clockwise})
  const contours=Array.from({length:n},(_,i)=>disk(2*i,mode==='alternating'&&!!(i%2)))
  // Opposite copies preserve winding as well as parity. The duplicates
  // have real splitting costs but never count as distinct intersections.
  for(let i=0;i<pairs;i++) contours.push(disk(2*i,false),disk(2*i,true))
  if(satellite) contours.push(disk(2*(n-1+radius),true))
  const u=3*radius
  const window=[[-u,1,0],[u,1,0],[u,u,0],[-u,u,0]]
  const request={operation:clip?'intersection':'union',operands:[
    {fillRule:mode==='parity'||clip?'evenodd':'nonzero',contours},
    {fillRule:'nonzero',contours:clip?[window]:[]},
  ]}
  const m=n+2*pairs
  return {id:['dense-circles',mode,n,pairs,Number(satellite)].join('/'),
    n,mode,pairs,satellite,request,expected:{
      arcCrossings:n*(n-1),lineArcCrossings:clip?2*n:0,tangencies:Number(satellite),
      splitIntervals:m*2*n+(clip?2*m+2*n+4:0)+2*Number(satellite),
      arrangementPoints:n*(n+1)+(clip?2*n+4:0)+Number(satellite),
      components:(clip?Math.floor((n+1)**2/4):mode==='envelope'?1:Math.ceil(n*n/2))+Number(satellite),
      edges:(clip?n*n+n:mode==='envelope'?2*n:2*n*n)+2*Number(satellite),
    }}
}

export function* denseCircleCases() {
  yield denseCircleCase(90,'parity',22,true)
  yield denseCircleCase(88,'clip',23)
  yield denseCircleCase(128,'alternating')
  yield denseCircleCase(160,'parity')
  yield denseCircleCase(160,'envelope',3,true)
}

function integer(text) {
  assert.ok(typeof text==='string'&&text.length<=4096&&/^-?\d+$/.test(text),'invalid coefficient')
  return BigInt(text)
}
function squareRoot(n) {
  if(!n)return 0n
  let x=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  for(;;) {
    const y=(x+n/x)>>1n
    if(y>=x)return x*x===n?x:null
    x=y
  }
}
const arcKey=(x,y2)=>x+','+y2
const clipKey=(x,sign)=>'line/'+x+'/'+sign

function exactKey(point,e,R) {
  const shift=BigInt(Math.max(0,e)), w=integer(point.w)<<BigInt(Math.max(0,-e))
  const r=integer(point.r)
  assert.ok(r>=0n&&w>0n,'invalid radical')
  let [x,y,u,v]=[point.x,point.y,point.u,point.v].map(a=>integer(a)<<shift)
  if(u||v) {
    const s=squareRoot(r)
    if(s!==null){x+=u*s;y+=v*s;u=v=0n}
  }
  assert.equal(x%w,0n,'non-integral x shift')
  // An irrational x occurs only at y=1. The rational and irrational
  // parts in a nontrivial quadratic field are unique.
  if(u) {
    assert.ok(!v&&y===w&&u*u*r===BigInt(R*R-1)*w*w,'invalid horizontal cut')
    return clipKey(x/w,u<0n?-1:1)
  }
  assert.ok(!y||!v,'irrational ordinate with nonzero shift')
  const y2=y*y+v*v*r
  assert.equal(y2%(w*w),0n,'non-integral squared height')
  return arcKey(x/w,(y<0n||v<0n?-y2:y2)/(w*w))
}

// On circle i, move along either half from left to right. After p
// crossings, exactly |p-i| other disks cover that interval. Their
// indices adjoin i. Alternating orientation makes nonzero winding
// equivalent to odd parity on every contiguous index range.
function boundary({n,mode,satellite}) {
  const R=2*n+1, clip=mode==='clip', envelope=mode==='envelope'
  const edges=new Map(), nodes=new Set(), labels=new Set()
  function add(from,to,id,branch,label,right=true) {
    const key=[from,to,id,branch].join('|')
    assert.ok(!edges.has(key),'duplicate expected edge')
    edges.set(key,{label,right})
    nodes.add(from);nodes.add(to);labels.add(label)
  }
  function label(l,h,side) {
    if(envelope) return 'body'
    // All the disks share a common x-axis interval. A contiguous block
    // touching either end of the chain meets the axis, connecting its
    // upper and lower portions. Every strictly internal block appears in
    // two disjoint lobes. y>=1 clipping keeps precisely the upper ones.
    return [l,h,clip||l===0||h===n-1?0:side].join('/')
  }
  for(let i=0;i<n;i++)for(const side of clip?[1]:[-1,1]) {
    const tip=sgn=>clip?clipKey(2*i,sgn):arcKey(2*i+sgn*R,0)
    const cuts=[tip(-1)]
    for(let j=0;j<n;j++)if(j!==i)
      cuts.push(arcKey(i+j,side*(R*R-(i-j)**2)))
    cuts.push(tip(1))
    for(let p=0;p<n;p++) {
      if(envelope&&p!==i) continue
      const inward=Math.abs(i-p)%2===0
      const l=p<i?p:i+Number(!inward), h=p>i?p:i-Number(!inward)
      // With material inside the disk the lower arc points right.
      const forward=(side<0)===inward
      add(cuts[forward?p:p+1],cuts[forward?p+1:p],i,side,label(l,h,side),forward)
    }
  }
  if(clip) {
    // Along y=1 all left endpoints precede all right endpoints. The
    // material lies above the clipping line and each selected span goes right.
    const cuts=[-1,1].flatMap(s=>Array.from({length:n},(_,i)=>clipKey(2*i,s)))
    for(let i=0;i<cuts.length;i+=2)
      add(cuts[i],cuts[i+1],'line',0,i<n?label(0,i,1):label(i-n+1,n-1,1))
  }
  if(satellite) {
    const a=arcKey(2*(n-1)+R,0), b=arcKey(2*(n-1)+3*R,0)
    add(a,b,'satellite',-1,'satellite')
    add(b,a,'satellite',1,'satellite',false)
  }
  return {edges,nodes,labels}
}

export function checkDenseCircles(row,g) {
  const {n,mode,pairs,satellite}=row
  const wanted=denseCircleCase(n,mode,pairs,satellite)
  assert.deepEqual(row.request,wanted.request,'unexpected input')
  const input=denseCircleInput(wanted)
  const expected=wanted.expected
  assert.equal(g.schema,'kjdraw.algebraic-region.v1')
  assert.equal(g.operation,input.operation)
  assert.deepEqual(g.operands,input.operands.map(o=>({fillRule:o.fillRule,count:o.contours.length})))
  assert.deepEqual(g.sources,input.operands.flatMap(o=>o.contours))
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  const {edges,nodes,labels}=boundary(wanted)
  assert.equal(edges.size,expected.edges)
  assert.equal(labels.size,expected.components)
  assert.equal(g.points.length,nodes.size,'point count')
  assert.equal(g.edges.length,edges.size,'edge count')
  assert.equal(g.loops.length,labels.size,'component count')
  assert.equal(g.holes.length,labels.size)
  const key=Array.from(g.points,p=>{
    const v=exactKey(p,g.exponent,2*n+1)
    assert.ok(nodes.delete(v),'unexpected or duplicate algebraic vertex')
    return v
  })
  const group=Array.from(g.edges,({from,to,ring,index,reverse})=>{
    assert.ok(Number.isSafeInteger(ring)&&ring>=0&&ring<g.sources.length&&
      Number.isSafeInteger(from)&&Number.isSafeInteger(to)&&typeof reverse==='boolean','edge metadata')
    const src=g.sources[ring]
    let id,branch
    if(src.closed) {
      assert.ok(index===0&&!reverse,'wrong clipping line')
      id='line'; branch=0
    } else {
      assert.ok(index===0||index===1,'invalid half')
      const x=src.center[0]
      id=x<2*n?x/2:'satellite'
      branch=Number(src.clockwise)===index?-1:1
    }
    const k=[key[from],key[to],id,branch].join('|')
    assert.ok(edges.has(k),'unexpected, repeated or reversed span')
    const {label,right}=edges.get(k)
    assert.equal(right,(index===0)!==reverse,'wrong source direction')
    edges.delete(k)
    return label
  })
  const used=new Set()
  for(const [i,loop] of g.loops.entries()) {
    assert.equal(g.holes[i],false,'unexpected hole')
    assert.ok(Array.isArray(loop)&&loop.length>=2&&loop.length<=g.edges.length)
    const label=group[loop[0]]
    assert.ok(labels.delete(label),'repeated component')
    let cursor=g.edges[loop[0]].from
    const seen=new Set()
    for(const j of loop) {
      assert.ok(Number.isSafeInteger(j)&&!used.has(j)&&group[j]===label,'wrong component or repeated edge')
      used.add(j)
      const edge=g.edges[j]
      assert.ok(edge.from===cursor&&!seen.has(cursor),'broken or pinched component')
      seen.add(cursor)
      cursor=edge.to
    }
    assert.equal(cursor,g.edges[loop[0]].from,'open component')
  }
  assert.equal(used.size,group.length,'unused edge')
  return {...expected,vertices:g.points.length}
}
