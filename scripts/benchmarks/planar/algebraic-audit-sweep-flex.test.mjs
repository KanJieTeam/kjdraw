import assert from 'node:assert/strict'
import {test} from 'node:test'
import {flexRings} from './algebraic-audit-sweep-flex.mjs'

const labels='BCDEFGA'
const cross=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v
const lower=([x,y])=>y<0n || y===0n && x<0n

// Equal -3/16 turns put the join at the midpoint plus 48/247
// times the left normal of the full chord. Never round a split.
function split([x,y],[u,v]) {
  return [247n*(x+u)-96n*(v-y),247n*(y+v)+96n*(u-x)].map(n=>{
    assert.equal(n%494n,0n,'off-grid split')
    const z=n/494n
    assert.ok(Number.isSafeInteger(Number(z)),'unsafe split')
    return z
  })
}

function arc([x,y],[u,v],k) {
  const dx=u-x,dy=v-y
  assert.ok(dx || dy,'collapsed arc')
  assert.ok(Number.isFinite(k) && k!==0)
  // Recover p/q from the actual binary64 value, including a one-ulp
  // perturbation. Rotate the chord by -/+ 2 atan(p/q) at its ends.
  let q=1n
  while (!Number.isInteger(k)) {
    k*=2
    q*=2n
  }
  const p=BigInt(k),c=q*q-p*p,s=2n*p*q
  return {start:[c*dx+s*dy,c*dy-s*dx],chord:[dx,dy],end:[c*dx-s*dy,c*dy+s*dx]}
}

function join({end},{start},name) {
  assert.equal(cross(end,start),0n,'broken tangent '+name)
  assert.ok(dot(end,start)>0n,'reversed tangent '+name)
}

function inspect(rows,bridge=-1/2) {
  assert.ok(Array.isArray(rows) && rows.length===7)
  const points=Array.from(rows,row=>{
    assert.ok(Array.isArray(row) && row.length===3)
    const [x,y,k]=row
    assert.ok(Number.isSafeInteger(x) && Number.isSafeInteger(y),'unsafe vertex')
    assert.ok(Number.isFinite(k) && k>0,'expected positive bulge')
    return [BigInt(x),BigInt(y)]
  })
  const [B,C,D,E,,,A]=points
  assert.deepEqual(B,[0n,0n])
  const X=split(A,C),Y=split(D,E)
  assert.equal(new Set([...points,X,Y].map(p=>p.join())).size,9)

  const ring=points.map((p,i)=>arc(p,points[(i+1)%7],rows[i][2]))
  let wraps=0
  for (const [i,{start,chord,end}] of ring.entries()) {
    join(ring.at(i-1),ring[i],labels[i])
    // Each half of a positive arc turns by less than pi. Count crossings
    // of the positive x axis to exclude smooth multiple windings.
    if (lower(start) && !lower(chord)) wraps++
    if (lower(chord) && !lower(end)) wraps++
  }
  assert.equal(wraps,1,'expected one CCW circuit')

  const ax=arc(A,X,-3/16),xc=arc(X,C,-3/16)
  const dy=arc(D,Y,-3/16),ye=arc(Y,E,-3/16)
  const bx=arc(B,X,-1/8),xy=arc(X,Y,bridge)
  join(ax,xc,'AXC')
  join(dy,ye,'DYE')
  join(bx,xy,'BXY')
  // R = |chord| (1+k²)/(4|k|). The two bridge radii scale with
  // chord length by 65/32 and 5/8 respectively.
  assert.notEqual(169n*dot(bx.chord,bx.chord),16n*dot(xy.chord,xy.chord),'equal bridge radii')

  // Each spoke meets the ring transversely. The two internal
  // crossings must also have distinct tangent lines.
  for (const [i,ray] of [[0,bx.start],[1,xc.end],[2,dy.start],[3,ye.end],[6,ax.start]])
    assert.notEqual(cross(ring[i].start,ray),0n,'tangent contact at '+labels[i])
  assert.notEqual(cross(xc.start,xy.start),0n,'tangent contact at X')
  assert.notEqual(cross(ye.start,xy.end),0n,'tangent contact at Y')
}

test('mixed angle 361 flex templates close once and continue all three interior paths exactly',()=>{
  let count=0
  for (const rows of flexRings()) {
    inspect(rows)
    count++
  }
  assert.ok(count>0,'no flex template')
})

function nextMagnitude(k) {
  const value=Float64Array.of(k)
  new BigUint64Array(value.buffer)[0]++
  return value[0]
}

test('mixed angle 361 rejects off-grid splits, displaced vertices and one-ulp tangent damage',()=>{
  for (const rows of flexRings()) {
    for (const i of [1,2,4]) {
      const [x,y,k]=rows[i]
      const moved=rows.with(i,[x+(x>0?-1:1),y,k])
      assert.throws(()=>inspect(moved),i===4?/broken tangent/:/off-grid split/)
    }
    for (const [i,[x,y,k]] of rows.entries()) {
      const damaged=rows.with(i,[x,y,nextMagnitude(k)])
      assert.throws(()=>inspect(damaged),/broken tangent/)
    }
    assert.throws(()=>inspect(rows,nextMagnitude(-1/2)),/broken tangent BXY/)
    // The negative reciprocal rotates the start ray by pi. Its determinant
    // still vanishes, so this failure specifically needs the dot product.
    assert.throws(()=>inspect(rows,2),/reversed tangent BXY/)
  }
})
