import assert from 'node:assert/strict'
import {test} from 'node:test'
import {chordLengths} from './algebraic-audit-sweep-lengths.mjs'

// Fixtures use signed, one-based chord names. Walk the displacements directly
// so the oracle never needs the constructor's half-edge indices or matrix.
function check(directions,walks,lengths) {
  assert.ok(Array.isArray(lengths))
  assert.equal(lengths.length,directions.length)
  const steps=directions.map(([x,y],i)=>{
    const k=lengths[i]
    assert.equal(typeof k,'bigint')
    assert.ok(k>0n,'nonpositive chord '+(i+1))
    return [BigInt(x)*k,BigInt(y)*k]
  })
  for (const walk of walks) {
    let x=0n,y=0n
    for (const h of walk) {
      const [dx,dy]=steps[Math.abs(h)-1]
      x+=h>0?dx:-dx
      y+=h>0?dy:-dy
    }
    assert.deepEqual([x,y],[0n,0n],'open walk '+walk)
  }
}

function candidates(directions,walks,target) {
  const encoded=walks.map(w=>w.map(h=>h>0?2*h-2:-2*h-1))
  return Array.from(chordLengths(directions.map(d=>d.slice()),encoded,target.slice()),lengths=>{
    check(directions,walks,lengths)
    return lengths.slice()
  })
}

function positive(directions,walks,target) {
  const results=candidates(directions,walks,target)
  assert.ok(results.length,'missing positive witness for '+JSON.stringify(walks))
  return results
}

test('three triangles share two diagonals under chord and face reversals',()=>{
  // (0,0), (12,0), (15,6), (9,14), (0,10) with diagonals from the origin.
  // Each triangle fixes its ratios, and the shared chords fix a common scale.
  const directions=[[1,0],[1,2],[-3,4],[-9,-4],[0,-1],[5,2],[9,14]]
  const ratios=[12n,3n,2n,1n,10n,3n,1n]
  const faces=[[1,2,-6],[6,3,-7],[7,4,5],[-5,-4,-3,-2,-1]]
  const target=[12,7,9,10,11,16,17]
  for (const mask of [0,0b0101101]) for (const reverse of [false,true]) {
    const flipped=i=>mask & (1<<i)
    const dirs=directions.map((d,i)=>flipped(i)?d.map(x=>-x):d)
    const walks=faces.map(w=>(reverse?w.toReversed().map(h=>-h):w)
      .map(h=>flipped(Math.abs(h)-1)?-h:h))
    // Retain every face once, then omit each dependent face in turn.
    for (let omit=-1;omit<walks.length;omit++) {
      const given=walks.filter((_,i)=>i!==omit)
      for (const lengths of positive(dirs,given,target)) {
        assert.deepEqual(lengths,ratios.map(r=>r*lengths[3]))
        if (omit>=0) check(dirs,[walks[omit]],lengths)
      }
    }
  }
})

test('a bridge traversed both ways cancels in the exterior walk',()=>{
  const triangle=[[1,0],[-3,4],[0,-1]]
  const dirs=[...triangle,...triangle,[10,1]]
  const walks=[[1,2,3],[-1,-3,-2,7,-6,-5,-4,-7]]
  for (const lengths of positive(dirs,walks,[3,5,4,6,10,8,Math.sqrt(101)]))
    check(dirs,[[4,5,6]],lengths)
})

test('64 chords close a flexible strip with alternating Euclidean widths',()=>{
  const dirs=[[0,1]],walks=[],target=[10]
  let left=1
  for (let i=0;i<21;i++) {
    const top=dirs.push([3,4],[0,1],[-3,-4])
    walks.push([top-2,top-1,top,-left])
    const width=i%2?20:5
    target.push(width,10,width)
    left=top-1
  }
  for (const lengths of positive(dirs,walks,target)) {
    // The oblique primitive has norm 5 and the upright has norm 1.
    for (const [i,[bottom]] of walks.entries()) {
      const width=5n*lengths[bottom-1]
      assert.ok(i%2?width>lengths[0]:width<lengths[0])
    }
  }
})

test('strict positivity excludes both a forced zero and a reversed closing chord',()=>{
  // In the first walk y forces the third multiplier to zero. In the
  // second, all signed x displacements are nonnegative and two are positive.
  assert.deepEqual(candidates([[1,0],[-1,0],[0,1]],[[1,2,3]],[3,4,5]),[])
  assert.deepEqual(candidates([[1,0],[0,1],[-1,-1]],[[1,2,-3]],[3,4,5]),[])
})

test('individually closable faces disagree on the length of a shared spoke',()=>{
  const m=2**40,M=BigInt(m)
  const dirs=[[1,0],[0,1],[-1,-1],[-1,1],[-1,-2],[2*m+1,m]]
  const faces=[[1,4,-2],[2,5,-3],[3,6,-1]]
  // Faces 1 and 2 force a=b=c. Face 3 forces a=(M+1)k and c=Mk.
  // Even the outer triangle admits a positive witness in isolation.
  check(dirs,faces.slice(0,2),[1n,1n,1n,1n,1n,1n])
  check(dirs,[faces[2]],[M+1n,1n,M,1n,1n,1n])
  check(dirs,[[-6,-5,-4]],[1n,1n,1n,3n*M+2n,3n*M+1n,3n])
  const target=[1,1,Math.SQRT2,Math.SQRT2,Math.sqrt(5),Math.sqrt(5)]
  positive(dirs.with(5,[2,1]),faces,target)
  assert.deepEqual(candidates(dirs,faces,target),[])
})

test('wide primitive directions close a rotated 3-4-5 triangle exactly',()=>{
  for (const bits of [30,40,48]) {
    // Multiplication by n+i preserves ratios. The first two directions
    // have determinant n²+1, beyond the exact integer range of binary64.
    const n=Math.floor(2**bits/5)
    const dirs=[[n,1],[-1,n],[4-3*n,-3-4*n]]
    for (const lengths of positive(dirs,[[1,2,3]],[3,4,5])) {
      const k=lengths[2]
      assert.deepEqual(lengths,[3n*k,4n*k,k])
    }
  }
})

test('a unit determinant survives nearly parallel directions and a one-unit negative control',()=>{
  const n=2**40
  const u=[n,n-1],v=[n+1,n],w=[-2*n-1,1-2*n]
  const walks=[[1,2,3]],target=[u,v,w].map(d=>Math.hypot(...d))
  const det=(a,b)=>BigInt(a[0])*BigInt(b[1])-BigInt(a[1])*BigInt(b[0])
  assert.equal(det(v,u),-1n)
  assert.equal(det(v,w),1n)
  for (const lengths of positive([u,v,w],walks,target))
    assert.deepEqual(lengths,Array(3).fill(lengths[0]))

  // Taking det(v, sum) now gives -a - n*c, strictly negative for a,c > 0.
  const changed=[w[0],w[1]-1]
  assert.equal(det(v,changed),-BigInt(n))
  assert.deepEqual(candidates([u,v,changed],walks,target),[])
})

test('a one-dimensional kernel supplies a wide right triangle beyond the target grids',()=>{
  const n=2**47+1
  const dirs=[[n,1],[-1,n],[-(n-1)/2,-(n+1)/2]]
  const walks=[[1,2,3]]
  check(dirs,walks,[1n,1n,2n])
  assert.deepEqual(positive(dirs,walks,[1,1,Math.SQRT2]),[[1n,1n,2n]])
})

test('a feasible fan can require more than 240 bits in its shortest integral solution',()=>{
  const n=9,m=2**27,M=BigInt(m)
  const dirs=[],walks=[],target=[],witness=[]
  // Spoke i is (1,i) times L_i. The rim direction (1,m+i+1)
  // forces m L_(i+1) = (m+1) L_i. Coprimality forces m^n to divide L_0.
  for (let i=0;i<=n;i++) {
    const length=M**BigInt(n-i)*(M+1n)**BigInt(i)
    dirs.push([1,i])
    target.push(Math.hypot(1,i))
    witness.push(length)
    if (i===n) break
    const rim=dirs.push([1,m+i+1])
    target.push(1)
    witness.push(length/M)
    walks.push([rim-1,rim,-(rim+1)])
  }
  assert.ok(witness[0]>2n**240n)
  check(dirs,walks,witness)
  // Exhaust the search and verify any output. An empty search proves nothing.
  candidates(dirs,walks,target)
})
