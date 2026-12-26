import assert from 'node:assert/strict'
import {test} from 'node:test'
import {shellExclusion} from './algebraic-audit-recovery-shell-proof.mjs'
import {placeShells} from './algebraic-audit-recovery-shells.mjs'

const dot=([x,y],[u,v])=>x*u+y*v
const det=([x,y],[u,v])=>x*v-y*u
const norm=p=>dot(p,p)
const minus=([x,y],[u,v])=>[x-u,y-v]

// Use twice the distance to the chord midpoint. Along either arc its
// extrema occur at the tips and arc midpoint, with squares s and s*k²
// for s = squared chord length. Each |k| is independently 1-2^-53, 1
// or 1+2^-52, so s*|k²-1| <= 32*3*2^-52 < 1/64. The arcs enclose the
// midpoint, so the disks with squared radii s +/- 1/64 sandwich the loop.
const radial=({p,q},[x,y])=>[2*x-p[0]-q[0],2*y-p[1]-q[1]]
const covered=(outer,tip)=>64*norm(radial(outer,tip))<=64*outer.s+1

// A straight spoke must avoid the open inner disk over its entire span.
// Minimize squared distance by the triangle side lengths. For an obtuse
// or right base angle the closest point is an endpoint, otherwise use
// the altitude. All comparisons after clearing denominators are integral.
function clears(inner,tip,target) {
  const a=radial(inner,tip),b=radial(inner,target)
  const u=norm(a),v=norm(b),w=norm(minus(b,a)),bound=64*inner.s-1
  if (Math.abs(u-v)>=w) return 64*Math.min(u,v)>=bound
  return 64*det(a,b)**2>=bound*w
}

function diameterChains() {
  // Label the two ends by their source rays. Grow from the innermost
  // diameter outwards, retaining the labels even when the axis bends.
  const sites=Array.from({length:25},(_,i)=>[i%5-2,Math.floor(i/5)-2])
  const pairs=[]
  for (const p of sites) for (const q of sites) if (p!==q)
    pairs.push({p,q,s:norm(minus(p,q)),next:[]})
  for (const pair of pairs) for (const h of sites) {
    if (h===pair.p || h===pair.q) continue
    assert.ok(!clears(pair,pair.p,h) || !clears(pair,pair.q,h))
  }
  for (const inner of pairs) for (const outer of pairs) {
    const {p,q}=inner
    if (p===outer.p || q===outer.q || p===outer.q || q===outer.p) continue
    if (!covered(outer,p) || !covered(outer,q) || !clears(inner,p,outer.p)) continue
    inner.next.push([outer,clears(inner,q,outer.q)])
  }
  const one=Array(6).fill(0),both=Array(6).fill(0)
  function visit(pair,i,valid) {
    one[i]++
    if (valid) both[i]++
    if (i<5) for (const [next,clear] of pair.next) visit(next,i+1,valid && clear)
  }
  for (const pair of pairs) visit(pair,0,true)
  // For a fixed inner pair the two eligible target sets are disjoint.
  // Thus the only multiplicity for a chain with both spokes is the global
  // exchange of the two labels.
  return {one,counts:both.map(n=>n/2)}
}

const O=99_000_000,step=2**-26,quarter=0.41421356237309503

// Build the source directly on a grid of step/128, including the left
// face walks. Tips are in CCW order starting at the positive x ray.
function shells(n) {
  const dirs=n===2?[[1,0],[-1,0]]:[[1,0],[0,1],[-1,0],[0,-1]]
  const levels=[1,2,4,8,16,32],origin=BigInt(O)<<33n
  const raw=levels.map((r,i)=>({center:[O,O,0],radius:r*step/128,clockwise:i%2===0}))
  raw.push([O-1,O,0,O+1,O])
  if (n===4) raw.push([O,O-1,0,O,O+1])
  const points=[],edges=[],walks=[],base={points:[],bulges:[]}
  function vertex(x,y) {
    base.points.push([O+x*2**-33,O+y*2**-33])
    return points.push({x:String(origin+BigInt(x)),y:String(origin+BigInt(y)),
      w:'1',u:'0',v:'0',r:'0'})-1
  }
  // Return the requested half-edge, storing each atom in source order.
  function edge(from,to,source,k,back) {
    const h=2*edges.length+Number(back)
    if (back) [from,to]=[to,from]
    edges.push({from,to,uses:[{source,reverse:false}]})
    base.bulges.push(back && k?-k:k)
    return h
  }
  const tips=[...levels,2**33].map(r=>dirs.map(([x,y])=>vertex(x*r,y*r)))
  const spokes=(a,b)=>dirs.map(([x,y],j)=>edge(a[j],b[j],y?7:6,0,x+y<0))
  const links=levels.map((_,i)=>spokes(tips[i],tips[i+1]))
  const arcs=levels.map((_,i)=>dirs.map((_,j)=>
    edge(tips[i][j],tips[i][(j+1)%n],i,n===2?1:quarter,raw[i].clockwise)))
  const center=n===4?vertex(0,0):null
  const core=n===4?spokes(Array(n).fill(center),tips[0]):edge(tips[0][1],tips[0][0],6,0,false)
  const outside=[]
  for (let j=n-1;j>=0;j--) outside.push(arcs[5][j]^1,links[5][j],links[5][j]^1)
  walks.push(outside)
  for (let i=0;i<6;i++) for (let j=0;j<n;j++) {
    const next=(j+1)%n
    const rest=i?[links[i-1][next]^1,arcs[i-1][j]^1,links[i-1][j]]:
      n===4?[core[next]^1,core[j]]:[core^j]
    walks.push([arcs[i][j],...rest])
  }
  const faces=walks.map((_,i)=>i?{shell:i,holes:[]}:{shell:null,holes:[0]})
  return {raw,graph:{exponent:-33,points,edges,walks,faces},base,tips,links,center,dirs}
}

test('two steps cannot fit six diameters with both straight spokes',()=>{
  const {raw,graph,base}=shells(2)
  const {one,counts}=diameterChains()
  assert.deepEqual(one,[600,12840,47824,40064,7536,64])
  assert.deepEqual(counts,[300,4880,12028,6428,536,0])
  assert.deepEqual(shellExclusion(raw,graph,base),{lower:3,counts})
})

test('increasing concentric radii alone allow a spoke to cut back into its own ring',()=>{
  // Center (1/2,0), radii sqrt(5)/2 and 3/2. The east spoke from (1,1)
  // to (2,0) hits the inner circle again halfway. A tangent is admissible.
  const inner={p:[1,1],q:[0,-1],s:5},outer={p:[2,0],q:[-1,0],s:9}
  assert.ok(covered(outer,inner.p) && covered(outer,inner.q))
  assert.equal(clears(inner,inner.p,outer.p),false)
  assert.equal(clears(inner,inner.p,[-1,2]),true)
})

test('the connector sign bounds cover both incident arcs and require every spoke',()=>{
  // In chord coordinates the support center is half a chord plus lambda
  // times its left normal divided by two. At the two ends the radial
  // vectors therefore have opposite chord components. The error in a
  // radial projection is bounded by |lambda-L| times a determinant <=32.
  for (const [n,L,lo,hi] of [[2,0,127,129],[4,1,53,54]]) {
    const {raw,graph,base,links}=shells(n)
    if (n===4) assert.deepEqual(shellExclusion(raw,graph,base),{lower:3,counts:[1,2,0]})
    // lambda decreases throughout each interval. At the exact endpoints
    // one neighboring bulge is already out of range.
    const arc=base.bulges.findIndex(k=>k!==0)
    for (const a of [lo,hi]) {
      assert.ok(32*Math.abs(128**2-a*a-L*256*a)<256*a)
      const bulges=base.bulges.with(arc,Math.sign(base.bulges[arc])*a/128)
      assert.equal(shellExclusion(raw,graph,{...base,bulges}),null)
    }
    for (const h of links.slice(0,5).flat()) {
      const i=h>>1
      const edges=graph.edges.toSpliced(i,1),bulges=base.bulges.toSpliced(i,1)
      assert.equal(shellExclusion(raw,{...graph,edges},{...base,bulges}),null)
      assert.equal(shellExclusion(raw,graph,{...base,
        bulges:base.bulges.with(i,Number.MIN_VALUE)}),null)
    }
  }
})

// For a quarter turn p -> q, put delta = (1-k²)/(2k) - 1. Prove the
// nearest word by the upper rounding midpoint, and 0 < delta < 1/128.
function checkQuarter() {
  const d=1n<<54n,k=BigInt(quarter*Number(d))
  const gap=2n*d*d-(d+k)**2n
  assert.ok(gap>0n && (2n*(d+k)+1n)**2n>8n*d*d)
  assert.ok(128n*gap<2n*d*k)
}

for (const n of [2,4]) test('three-step placement preserves all '+n+'-arc rings and spokes',()=>{
  const {raw,graph,base,tips,dirs,center}=shells(n)
  const original=structuredClone(base)
  const image=placeShells(raw,graph,base)
  assert.ok(image)
  assert.deepEqual(base,original)
  // All coordinates, including the axis ends, stay in the same binade.
  const moves=image.flatMap((p,i)=>p.map((x,j)=>Math.abs(x-base.points[i][j])/step))
  assert.ok(moves.every(Number.isSafeInteger))
  assert.equal(Math.max(...moves),3)
  assert.equal(new Set(image.map(p=>p.join())).size,base.points.length)
  if (n===4) checkQuarter()

  // Double the grid coordinates to allow a common half-step center.
  const grid=image.map(p=>p.map(x=>(x-O)/step))
  const c=grid[tips[0][0]].map((x,j)=>x+grid[tips[0][n/2]][j])
  const local=id=>grid[id].map((x,j)=>2*x-c[j])
  if (n===4) assert.deepEqual(local(center),[0,0])
  const rows=tips.map(row=>row.map(local))
  let prior=0
  for (let i=0;i<6;i++) {
    const [x,y]=rows[i][0],r=norm(rows[i][0])
    // The halves form a disk. The quarters bound the intersection of
    // four disks |z|² + delta*(p+q).z <= (1+delta)*r. In each sector
    // its own p+q maximizes the dot product, so the active arcs join
    // CCW, lie within |z|²<=r and enclose |z|²<(1-delta)*r.
    assert.ok(128*prior<127*r)
    prior=r
    for (const [j,[u,v]] of dirs.entries()) {
      const a=rows[i][j],b=rows[i+1][j]
      assert.deepEqual(a,[u*x-v*y,v*x+u*y])
      // Each ray stays in its own half-open quadrant. Squared radius
      // increases along each straight segment, including a tangent start.
      // Convexity keeps it inside the next ring until its endpoint.
      for (const p of [a,b]) assert.ok(dot([u,v],p)>0 && det([u,v],p)>=0)
      assert.ok(dot(a,minus(b,a))>=0)
    }
  }
})
