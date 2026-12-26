import assert from 'node:assert/strict'
import {test} from 'node:test'

// Synthetic CCW minor arcs of varying radii. The offline seed gives an
// attainable bound on primitive chord components, with no optimality claim.
const n=17,q=2048n
const turns=[121,256,64,256,264,236,64,264,256,64,236,264,48,146,264,256,172]
const weights=[2,6,82,19,33,4284,36,1481,56,38,35716,60,181,2,87,3,2]
const first=[10100768n,-33764351n]
const abs=x=>x<0n?-x:x
const mul=([x,y],[u,v])=>[x*u-y*v,x*v+y*u]
const sub=([x,y],[u,v])=>[x-u,y-v]
const cross=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v

function primitive([x,y]) {
  let a=abs(x),b=abs(y)
  while (b) [a,b]=[b,a%b]
  assert.ok(a>0n,'zero chord')
  return [x/a,y/a]
}

function drawing(steps=weights) {
  const points=[[-260211624,-11414465]]
  let d=first
  for (const [i,k] of turns.entries()) {
    const w=BigInt(steps[i])
    assert.ok(w>0n)
    const end=d.map((v,j)=>BigInt(points[i][j])+w*v)
    const point=end.map(Number)
    assert.deepEqual(point.map(BigInt),end)
    points.push(point)
    // With z = q + i p, the successive chord rays differ by (z z')².
    const z=mul([q,BigInt(k)],[q,BigInt(turns[(i+1)%n])])
    d=primitive(mul(d,mul(z,z)))
  }
  assert.deepEqual(d,first)
  return {points,bulges:turns.map(p=>p/Number(q))}
}

// Recover both tangent rays directly from the binary64 endpoints and
// bulge. Even one ulp at the smallest bulge (48/2048) fits this grid.
function arc(a,b,k) {
  assert.ok(k>0 && k<1)
  const r=1n<<58n,p=BigInt(k*2**58),s=r*r-p*p,t=2n*r*p
  const d=sub(b,a),[x,y]=d
  return {a,b,d,s,t,start:[s*x+t*y,s*y-t*x],end:[s*x-t*y,s*y+t*x]}
}

function readRing({points,bulges}) {
  assert.equal(points.length,n+1)
  assert.equal(bulges.length,n)
  assert.deepEqual(points[n],points[0],'open walk')
  assert.equal(new Set(points.map(p=>p.join())).size,n)
  const grid=points.map(p=>p.map(BigInt))
  return bulges.map((k,i)=>arc(grid[i],grid[i+1],k))
}

function checkTurns(arcs) {
  let wraps=0
  for (const [i,{start,end}] of arcs.entries()) {
    const incoming=arcs.at(i-1).end
    assert.equal(cross(incoming,start),0n,'tangent mismatch at vertex '+i)
    assert.ok(dot(incoming,start)>0n,'reversed tangent at vertex '+i)
    assert.ok(cross(start,end)>0n)
    // Each CCW turn is shorter than pi. Count crossings of the +x ray.
    if (start[1]<0n && end[1]>=0n) wraps++
  }
  assert.equal(wraps,1)
}

// The open minor arc of chord d is strictly right of its directed line.
// The other open arc lies inside the triangle of its endpoints u,v and
// their tangent intersection C = (u+v)/2 - t*left(e)/(2s). Prove it is
// strictly left of d by testing 2s times the signed side of C. Endpoints
// may lie on the line, allowing adjacent arcs to share their common tip.
function checkLeft({a,d},{a:u,b:v,d:e,s,t}) {
  const x=cross(d,sub(u,a)),y=cross(d,sub(v,a))
  assert.ok(x>=0n && y>=0n,'endpoint right of chord')
  assert.ok(s*(x+y)>t*dot(d,e),'tangent triangle not separated')
}

function checkSeparation(arcs) {
  for (const a of arcs) for (const b of arcs) if (a!==b) checkLeft(a,b)
}

function chordPeak(arcs) {
  const components=arcs.flatMap(({d})=>primitive(d).map(abs))
  const peak=components.reduce((a,b)=>a>b?a:b)
  assert.ok(peak<2n**26n,'chord exceeds 26 bits')
  return peak
}

test('seventeen dyadic arcs close exactly with 26-bit primitive chord components',()=>{
  const image=drawing(),arcs=readRing(image)
  assert.equal(Math.max(...image.points.flat().map(Math.abs)),260539880)
  assert.equal(chordPeak(arcs),35191808n)
  checkTurns(arcs)
  checkSeparation(arcs)
})

test('one step, one grid unit and one bulge ulp break distinct ring checks',()=>{
  const open=drawing(weights.with(5,weights[5]+1))
  assert.throws(()=>readRing(open),/open walk/)
  const moved=drawing()
  moved.points[8][0]++
  assert.throws(()=>chordPeak(readRing(moved)),/chord exceeds 26 bits/)
  const bent=drawing()
  const value=Float64Array.of(bent.bulges[0])
  new BigUint64Array(value.buffer)[0]++
  bent.bulges[0]=value[0]
  // The same closed, simple ring now fails tangency across the seam.
  const arcs=readRing(bent)
  checkSeparation(arcs)
  assert.throws(()=>checkTurns(arcs),/tangent mismatch at vertex 0/)
})

test('parallel chords alone miss two crossings of perturbed minor arcs',()=>{
  // Both are graphs over [-2048,2048]. At both ends B is one unit
  // higher, but the midpoint heights are -121 and 1-123 = -122.
  const a=arc([-2048n,0n],[2048n,0n],121/2048)
  const b=arc([-2048n,1n],[2048n,1n],123/2048)
  assert.throws(()=>checkLeft(a,b),/tangent triangle not separated/)
})
