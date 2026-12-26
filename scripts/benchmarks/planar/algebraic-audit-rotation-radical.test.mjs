import assert from 'node:assert/strict'
import {test} from 'node:test'
import {verifyRotation} from './algebraic-audit-rotation-proof.mjs'

const point=(x,y,w=1n,u=0n,v=0n,r=0n)=>({
  x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),
})

// Each diameter or line is supplied twice, in opposite directions.
// Return the half-edges along the first source even when stored backwards.
function fixture(exponent,gridExponent,...points) {
  const raw=[],edges=[],graph={exponent,points,edges}
  function tip(x,y,p) {
    return [points.push(p)-1,x,y]
  }
  function split([a,x,y],[b,s,t],bulge,...cuts) {
    const source=raw.length
    raw.push([x,y,bulge,s,t],[s,t,-bulge,x,y])
    const ids=[a,...cuts,b]
    return ids.slice(1).map((to,i)=>{
      const from=ids[i],index=edges.length,reverse=index%3===1
      const uses=[{source,reverse},{source:source+1,reverse:!reverse}]
      edges.push(reverse?{from:to,to:from,uses}:{from,to,uses})
      return 2*index+Number(reverse)
    })
  }
  return {raw,graph,evidence:{gridExponent},tip,split}
}

// Move powers of two from the coordinates into the graph exponent,
// expand the radicand by a square and retain a common unreduced factor.
function equivalent(graph) {
  const points=graph.points.map(({x,y,w,u,v,r},i)=>{
    const k=(1n<<BigInt(540+i))+3n,t=BigInt(i+5)
    return point(BigInt(x)*t*k,BigInt(y)*t*k,BigInt(w)*t*k<<19n,
      BigInt(u)*t,BigInt(v)*t,BigInt(r)*k*k)
  })
  return {...graph,exponent:graph.exponent+19,points}
}

// Even after a swap, every half-edge occurs once in a closed walk.
function check({raw,graph,evidence},walks,expected,bad) {
  const {edges}=graph
  const start=h=>h&1?edges[h>>1].to:edges[h>>1].from
  function covered(cycles) {
    const seen=new Set()
    for (const cycle of cycles) {
      let previous=cycle.at(-1)
      for (const h of cycle) {
        assert.equal(start(previous^1),start(h))
        seen.add(h)
        previous=h
      }
    }
    assert.equal(seen.size,expected.halfEdges)
    assert.equal(cycles.flat().length,expected.halfEdges)
  }
  covered(walks)
  for (const cycles of bad) covered(cycles)
  for (const g of [graph,equivalent(graph)]) {
    const verify=walks=>verifyRotation(raw,{...g,walks},evidence)
    assert.deepEqual(verify(walks),expected)
    for (const cycles of bad) assert.throws(()=>verify(cycles),/rotation successor mismatch/)
  }
}

const back=path=>path.toReversed().map(h=>h^1)
function swap(list,i,j) {
  return list.with(i,list[j]).with(j,list[i])
}

// N is U rotated left. Relative to O, diameters [-a N, b N] with
// a=2^k, b=2^(1-k) all cut the axis at P+/- = +/- sqrt(2) U.
// Towards b N the tangents are +/- (b-a)/2 U + sqrt(2) N.
// Thus clockwise order at P+ visits decreasing k on each side of
// the axis, and at P- it visits increasing k.
function pencil([ux,uy],[ox,oy],m,scale) {
  const D=1n<<BigInt(m),unit=2**(scale-m)
  const X=D*BigInt(ox),Y=D*BigInt(oy)
  const pole=s=>point(X,Y,1n,s*D*BigInt(ux),s*D*BigInt(uy),2n)
  const sample=fixture(scale-m,scale-m,pole(1n),pole(-1n))
  function end(u,v,t) {
    const x=X+t*BigInt(u),y=Y+t*BigInt(v)
    assert.equal(BigInt(Number(x)),x)
    assert.equal(BigInt(Number(y)),y)
    return sample.tip(Number(x)*unit,Number(y)*unit,point(x,y))
  }
  const left=new Map(),right=new Map()
  for (const k of [0,m,-2,1-m,m+1,1,3,-m]) {
    const a=end(-uy,ux,-(D<<BigInt(k))),b=end(-uy,ux,D<<BigInt(1-k))
    const [l,r]=sample.split(a,b,1,0)
    const [s,t]=sample.split(a,b,-1,1)
    left.set(k,[l^1,s])
    right.set(k,[r,t^1])
  }
  const [lo,mid,hi]=sample.split(end(ux,uy,-2n*D),end(ux,uy,2n*D),0,1,0)
  const keys=[m+1,m,3,1,0,-2,1-m,-m]
  const paths=[...keys.map(k=>left.get(k)),[mid^1],...keys.map(k=>right.get(k))]
  // Each walk goes from P+ to P- then returns on the preceding path.
  // Only the outer walk makes excursions to the two line endpoints.
  const walks=order=>order.map((path,i)=>i?[...path,...back(order[i-1])]:
    [hi,hi^1,...path,lo^1,lo,...back(order.at(-1))])
  const bad=paths.slice(1).map((_,i)=>walks(swap(paths,i,i+1)))
  check(sample,walks(paths),{vertices:20,halfEdges:70,maxDegree:18},bad)
}

test('translated conjugate cuts retain opposite rotations in all four quadrants',()=>{
  for (const axis of [[3,4],[-4,3],[-3,-4],[4,-3]]) pencil(axis,[11,-7],8,-13)
})

test('oblique rays differing from the axis by less than 2^-490 keep their order',()=>{
  for (const axis of [[1,1],[-3,4]]) pencil(axis,[0,0],500,-480)
})

// Let d be the smallest binary64 and H=2^28. A diameter between
// ((k-j)d,H) and (-(k+j)d,-H) has center (-jd,0). Since k²-j²=225,
// every CCW half contains P=(0,sqrt(H²+225d²)) and excludes -P.
// At P the outgoing tangents (-P.y,jd) turn clockwise with increasing j.
// Both sides of the horizontal seam are closer than d radians to it.
test('subnormal offsets straddle both exact horizontal tangents at a surd cut',()=>{
  const d=Number.MIN_VALUE,H=2**28,D=1n<<1074n,Y=BigInt(H)*D
  const sample=fixture(0,-1074,point(0,0,D,0,1,Y*Y+225n))
  const out=new Map(),incoming=new Map()
  // The pair (112,113) puts a source endpoint exactly at x=d.
  const pairs=[[8,17],[-36,39],[112,113],[0,15],[-20,25],[36,39],[-8,17],[20,25],[-112,113]]
  for (const [j,k] of pairs) {
    assert.equal(k*k-j*j,225)
    const a=sample.tip((k-j)*d,H,point(k-j,Y,D))
    const b=sample.tip(-(k+j)*d,-H,point(-k-j,-Y,D))
    const [first,last]=sample.split(a,b,1,0)
    incoming.set(j,first^1)
    out.set(j,last)
  }
  const [down,up]=sample.split(sample.tip(0,0,point(0,0)),sample.tip(0,2*H,point(0,2*H)),0,0)
  const keys=[-112,-36,-20,-8,0,8,20,36,112]
  const rays=[up,...keys.map(j=>incoming.get(j)),down^1,...keys.map(j=>out.get(j))]
  const walks=order=>[order.flatMap(h=>[h,h^1])]
  const bad=rays.map((_,i)=>walks(swap(rays,i,(i+1)%rays.length)))
  check(sample,walks(rays),{vertices:21,halfEdges:40,maxDegree:20},bad)
})

// The upper half centered at (0,-d) and lower half centered at (0,d)
// share both cuts (+/-z,0), z²=H²-d². At the right cut the rays in
// clockwise order are (-d,z), (d,z), (d,-z), (-d,-z).
test('the second use must agree even on a lens with two shared irrational endpoints',()=>{
  const d=Number.MIN_VALUE,H=2**28,D=1n<<1074n,Y=BigInt(H)*D
  const pole=s=>point(0,0,D,s,0,Y*Y-1n)
  const sample=fixture(0,-1074,pole(1),pole(-1))
  const {raw,graph,evidence}=sample
  function half(s) {
    const right=sample.tip(H,s*d,point(Y,s,D)),left=sample.tip(-H,s*d,point(-Y,s,D))
    const path=sample.split(right,left,-s,0,1)
    // Describe the reverse use as a native arc, from west to east.
    raw[raw.length-1]={center:[0,s*d,0],radius:H,clockwise:s<0,startAngle:Math.PI,endAngle:0}
    return path
  }
  const [a,b,c]=half(-1),[e,f,g]=half(1)
  for (const {uses} of graph.edges) uses[1].half=0
  const lens=[b,f^1]
  const outer=(i,j,k,l)=>[b^1,i,i^1,j,j^1,f,k,k^1,l,l^1]
  const walks=[lens,outer(e^1,a^1,c,g)]
  check(sample,walks,{vertices:6,halfEdges:12,maxDegree:4},
    [[lens,outer(a^1,e^1,c,g)],[lens,outer(e^1,a^1,g,c)]])

  // Exchange only the secondary source on one central edge. Compensate
  // its sense so signed curvature still agrees. The two tangents now
  // differ by 2 atan(d/z), below the binary64 range at both ends.
  for (const [h,other] of [[b,f],[f,b]]) {
    const bad=structuredClone({...graph,walks})
    const use=bad.edges[h>>1].uses[1]
    use.source=graph.edges[other>>1].uses[1].source
    use.reverse=!use.reverse
    assert.throws(()=>verifyRotation(raw,bad,evidence),/rotation use direction mismatch/)
  }
})
