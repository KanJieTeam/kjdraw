import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditExpansion,replayExpansion} from './algebraic-audit-recovery-expand.mjs'
import {shellExclusion} from './algebraic-audit-recovery-shell-proof.mjs'

const directions=[[1,0],[0,1],[-1,0],[0,-1]]
const dot=([x,y],[u,v])=>x*u+y*v
const squared=p=>dot(p,p)
const turn=([x,y])=>[-y || 0,x]
const sites=Array.from({length:25},(_,i)=>[i%5-2,Math.floor(i/5)-2])

// In chord coordinates (along, right), every CCW arc with 0 < k < 1/2
// lies in the trapezoid (0,0), (2,3), (10,3), (12,0) scaled by 1/12.
// Its sagitta is k/2 < 1/4 and its maximum slope 2k/(1-k²) < 4/3 < 3/2.
// A ray P+tD, t>0, must exceed P's projection on EACH of D and D +/- JD.
// Test the three maxima separately, allowing even different contact points.
function possibleRays([x,y],[u,v],[s,t]) {
  const dx=u-x,dy=v-y
  let mask=0
  for (const [i,j] of directions) {
    const possible=[-1,0,1].every(m=>{
      const a=i-m*j,b=j+m*i
      const along=a*dx+b*dy,right=a*dy-b*dx
      return 12*(a*(x-s)+b*(y-t))+
        Math.max(0,12*along,2*along+3*right,10*along+3*right)>0
    })
    mask=2*mask+Number(possible)
  }
  return mask
}

// All 25 sites must be used, including the freely placed axis junction.
// Every remaining site is strictly interior, so all four open rays must
// hit the boundary. Try six cyclic orders on every unordered four-set.
function extend(paths,rays,expected) {
  const next=[]
  let tried=0
  for (const path of paths) {
    const taken=new Set(path.flat())
    const free=sites.map((_,i)=>i).filter(i=>!taken.has(i)),n=free.length
    for (let i=0;i<n;i++) for (let j=i+1;j<n;j++)
      for (let k=j+1;k<n;k++) for (let l=k+1;l<n;l++) {
        const a=free[i],x=free[j],y=free[k],z=free[l]
        const rest=free.filter(p=>p!==a && p!==x && p!==y && p!==z)
        for (const [b,c,d] of [[x,y,z],[y,z,x],[z,x,y],[x,z,y],[z,y,x],[y,x,z]]) {
          tried++
          if (rest.every(p=>(rays[a][b][p]|rays[b][c][p]|rays[c][d][p]|rays[d][a][p])===15))
            next.push([...path,[a,b,c,d]])
        }
      }
  }
  assert.equal(tried,expected)
  return next
}

const quarter=0.41421356237309503,ulp=2**-54

// For consecutive tips q,Jq of a square, the arc center is -h(q+Jq)
// where h=(1-k²-2k)/(4k) decreases with k. The support disk is
//   |z|² + 2h z.(q+Jq) <= (1+2h) |q|².
// For |z|² <= 9|q|²/10 the dot product has magnitude below 2|q|².
// Thus |h| < 1/64 puts this entire core strictly inside every support
// disk (6/64 < 1/10), even with independent bulges on the four arcs.
function checkBulges() {
  const d=1n<<55n,n=d+BigInt(quarter*2**55)
  assert.ok(n*n<2n*d*d && (n+1n)**2n>2n*d*d) // nearest, strictly below sqrt(2)-1
  assert.ok(quarter-ulp>53/128 && quarter+ulp<54/128)
  for (const k of [53,54]) assert.ok(64*Math.abs(128**2-k*k-256*k)<4*k*128)
}

test('four open rays and straight spoke midpoints exclude all six-ring 5x5 embeddings',()=>{
  checkBulges()
  const rays=sites.map(a=>sites.map(b=>sites.map(p=>possibleRays(a,b,p))))
  const first=extend([[]],rays,75900)
  const second=extend(first,rays,35910)
  const third=extend(second,rays,28560)
  assert.deepEqual([first.length,second.length,third.length],[1,2,2])

  for (const path of third) {
    // Square symmetry is an outcome of the search. The origin is still
    // unused, hence inside the third ring and so is its entire core.
    assert.ok(path.flat().every(i=>squared(sites[i])>0))
    const [outer,middle,inner]=path.map(ids=>ids.map(i=>sites[i]))
    for (const ring of [outer,middle,inner]) for (const [i,p] of ring.entries()) {
      assert.equal(squared(p),ring===outer?8:5)
      assert.deepEqual(ring[(i+1)%4],turn(p))
    }
    // Every possible straight connector between layers 2 and 3 has
    // midpoint in the third ring's core. It would have to cross back out.
    for (const [x,y] of inner) for (const [u,v] of middle)
      assert.ok(10*squared([x+u,y+v])<=4*9*5)
  }
})

const O=99_000_000,step=2**-26
async function example() {
  const raw=Array.from({length:6},(_,i)=>({
    center:[O,O,0],radius:step/2**(i+2),clockwise:i%2===1
  }))
  raw.push([O-1,O,0,O+1,O],[O,O-1,0,O,O+1])
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:0,end:[a[3],a[4],0]}:structuredClone(a)))
  assert.deepEqual([graph.points.length,graph.edges.length],[29,52])
  const proof=auditExpansion(raw,graph)
  assert.ok(proof)
  // O and both axis ends lie strictly inside the same binary64 binade.
  const grid=proof.candidate.points.map(p=>p.map(x=>(x-O)/step))
  assert.ok(grid.flat().every(Number.isSafeInteger))
  return {raw,graph,proof,grid,ids:levels(raw,graph,proof.oneStep.base)}
}

// Follow the two original line sources to label the tips E,N,W,S.
// No assumption on vertex numbering or on the angles of the new spokes.
function levels(raw,graph,base) {
  const [x,y]=[6,7].map(source=>{
    const next=new Map()
    for (const {from,to,uses:[use]} of graph.edges) if (use.source===source)
      next.set(use.reverse?to:from,use.reverse?from:to)
    assert.equal(next.size,14)
    const [a,b]=raw[source]
    const ids=[base.points.findIndex(([u,v])=>a===u && b===v)]
    for (let i=0;i<14;i++) ids.push(next.get(ids.at(-1)))
    assert.deepEqual(base.points[ids.at(-1)],raw[source].slice(3))
    return ids
  })
  assert.equal(x[7],y[7])
  assert.equal(new Set([...x,...y]).size,29)
  return Array.from({length:8},(_,r)=>[x[7+r],y[7+r],x[7-r],y[7-r]])
}

test('the three-step candidate preserves nesting and four straight spokes per gap',async()=>{
  checkBulges()
  const {raw,graph,proof,grid,ids}=await example()
  const {oneStep:{base},candidate,result}=proof
  assert.deepEqual(shellExclusion(raw,graph,base),{lower:3,counts:[1,2,0]})
  assert.deepEqual([result.capacity,result.lower,result.upper],[2,3,3])
  assert.equal(new Set(grid.map(p=>p.join())).size,29)
  const moves=grid.flatMap((p,i)=>p.map((x,j)=>Math.abs(x-(base.points[i][j]-O)/step)))
  assert.equal(Math.max(...moves),3)
  assert.deepEqual(candidate.bulges,base.bulges)
  for (const [i,{from,to,uses:[{source,reverse}]}] of graph.edges.entries()) {
    if (source>=6) {
      assert.equal(candidate.bulges[i],0)
      continue
    }
    const sign=raw[source].clockwise===reverse?1:-1
    assert.equal(candidate.bulges[i],sign*quarter)
    const ring=ids[6-source],j=ring.indexOf(from)
    assert.ok(j>=0 && to===ring[(j+4+sign)%4])
  }

  // With the nearest k, h>0. In the sector q..Jq each ray meets the
  // support circle once (origin inside). Its arc stays within |q| since
  // z.(q+Jq) >= |z||q| in that sector. Each next core covers this disk.
  const rows=ids.map(row=>row.map(id=>grid[id]))
  assert.deepEqual(rows.map(row=>squared(row[0])),[0,1,4,5,10,13,18,2**52])
  for (let r=0;r<7;r++) for (let j=0;j<4;j++) {
    assert.deepEqual(base.points[ids[r][j]],[O,O])
    const p=rows[r][j],q=rows[r+1][j]
    assert.deepEqual(turn(q),rows[r+1][(j+1)%4])
    if (r<6) assert.ok(10*squared(p)<9*squared(q))
    else assert.deepEqual(candidate.points[ids[7][j]],base.points[ids[7][j]])
    // Radius strictly increases after p, even at equality. The four
    // segments are rotations in disjoint sectors of width < pi/2.
    // Until q each stays within the next sector's convex support disk
    // because p is in its core. The central spokes share only the origin.
    assert.ok(dot(p,q)>=squared(p))
  }
})

test('each of four spokes meets its arc twice if the bulge increases by one ulp',async()=>{
  const {raw,graph,proof,grid,ids}=await example()
  const edge=(a,b)=>graph.edges.findIndex(({from,to})=>
    a===from && b===to || a===to && b===from)
  for (const [j,id] of ids[2].entries()) {
    const next=ids[2][(j+1)%4],out=ids[3][j]
    const arc=edge(id,next),spoke=edge(id,out)
    const p=grid[id],q=turn(p)
    assert.equal(squared(p),4)
    assert.deepEqual(grid[next],q)
    assert.deepEqual(grid[out],p.map((x,i)=>x+q[i]/2))

    // On z=p+t Jp/2 the support equation reduces to t(t+4h)=0.
    // The second root -4h=(k²+2k-1)/k moves from behind the endpoint
    // into (0,1), strictly inside both the arc sector and the spoke.
    const d=1n<<54n
    const numerator=k=>k*k+2n*k*d-d*d
    const bad=structuredClone(proof),bulges=bad.candidate.bulges
    const k=BigInt(Math.abs(bulges[arc])*2**54)
    assert.ok(numerator(k)<0n)
    assert.ok(numerator(k+1n)>0n && numerator(k+1n)<(k+1n)*d)
    bulges[arc]+=Math.sign(bulges[arc])*ulp
    assert.throws(()=>replayExpansion(raw,graph,bad),error=>{
      assert.equal(error.message,'rounded non-vertex contact')
      assert.deepEqual(new Set(error.witness.edges),new Set([arc,spoke]))
      return true
    })
  }
})
