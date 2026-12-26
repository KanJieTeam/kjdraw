import assert from 'node:assert/strict'
import {test} from 'node:test'
import {sweepPaths} from './algebraic-audit-sweep-paths.mjs'
import {checkSweepPath} from './algebraic-audit-sweep-proof.mjs'

// Synthetic incidence and signed outward rays only. Half-edges 2i and
// 2i+1 leave the first and second endpoint of the stored pair respectively.
const graph=(...pairs)=>({edges:pairs.map(([from,to])=>({from,to}))})
const ring=graph([1,0],[2,3],[0,3],[1,2])
const turns=[-.25,.5,-.75,Number.MIN_VALUE]
const labels=[1,2,3,4,-2,-4,-1,-3]
const ccw=[1,6,2,5],cw=[0,4,3,7]

test('mixed storage gives one CCW ring, while either traversal replays from every start',()=>{
  for (const sense of [1,-1]) {
    const initial=turns.map(k=>sense*k)
    assert.deepEqual(sweepPaths(ring,initial,labels),[sense===1?ccw:cw])
    for (const [walk,dir] of [[ccw,sense],[cw,-sense]]) {
      for (let i=0;i<walk.length;i++) {
        const path=walk.slice(i).concat(walk.slice(0,i))
        assert.equal(checkSweepPath(ring,initial,labels,path),dir)
      }
    }
  }
})

test('a tangent fan keeps both parallel edges after a digon and a dead end',()=>{
  // From 1 the four choices are back to 0, out to 4, or on to 2 via
  // either h6 or h9. Both successful branches must reuse the suffix.
  const g=graph([0,1],[1,0],[1,4],[1,2],[2,1],[2,3],[3,0])
  const k=[1,1,1,1,-1,1,1]
  const rays=[1,2,-2,-1,-2,6,-2,8,8,-2,-8,12,-12,-1]
  const a=[0,6,10,12],b=[0,9,10,12]
  assert.deepEqual(sweepPaths(g,k,rays).toSorted(),[a,b])
  assert.equal(checkSweepPath(g,k,rays,a),1)
  assert.equal(checkSweepPath(g,k,rays,b),1)
  assert.throws(()=>checkSweepPath(g,k,rays,[0,2]),/invalid sweep path/)
  // Flattening one parallel edge must leave the other branch intact.
  assert.deepEqual(sweepPaths(g,k.with(3,0),rays),[b])
  assert.deepEqual(sweepPaths(g,k.with(4,0),rays),[a])
})

test('two triangles touching at 2 cannot certify one six-arc circuit',()=>{
  const g=graph([0,1],[1,2],[2,3],[3,4],[4,2],[2,0])
  const k=[1,1,1,1,1,1]
  const rays=[1,2,-2,4,-4,6,-6,8,-8,4,-4,-1]
  const left=[0,2,10],right=[4,6,8],joined=[0,2,4,6,8,10]
  assert.deepEqual(sweepPaths(g,k,rays).toSorted(),[left,right])
  for (const path of [left,right]) assert.equal(checkSweepPath(g,k,rays,path),1)
  // Both forgeries fit the edge count and every consecutive join is smooth.
  for (const path of [joined,[...left,...left]]) {
    assert.throws(()=>checkSweepPath(g,k,rays,path),/repeated sweep edge or vertex/)
  }

  // Split the two visits into distinct tangent classes. The only smooth
  // closed walk now visits 2 twice, including when started away from 2.
  const crossed=rays.with(9,10).with(10,-10)
  assert.deepEqual(sweepPaths(g,k,crossed),[])
  assert.throws(()=>checkSweepPath(g,k,crossed,joined),/repeated sweep edge or vertex/)
})

test('a line or a single wrong turn breaks the ring in both directions',()=>{
  for (const [i,k] of turns.entries()) for (const replacement of [0,-0,-k]) {
    const initial=turns.with(i,replacement)
    assert.deepEqual(sweepPaths(ring,initial,labels),[])
    for (const path of [ccw,cw]) {
      assert.throws(()=>checkSweepPath(ring,initial,labels,path),/inconsistent sweep turn/)
    }
  }
})

test('parallel same-sense rays and split classes fail at every join, including closure',()=>{
  // h4 is the final outward ray paired with h1 at the start of ccw.
  for (const h of [4,5,6,7]) for (const value of [-labels[h],h+1]) {
    const rays=labels.with(h,value)
    assert.deepEqual(sweepPaths(ring,turns,rays),[])
    for (const path of [ccw,cw]) {
      assert.throws(()=>checkSweepPath(ring,turns,rays,path),/broken smooth cycle/)
    }
  }
})

test('replay rejects forged indices, broken incidence and incomplete evidence',()=>{
  const verify=path=>checkSweepPath(ring,turns,labels,path)
  for (const path of [null,{},new Uint8Array(ccw),[],[1,6],[...ccw,1]]) {
    assert.throws(()=>verify(path),/invalid sweep path/)
  }
  for (const h of [-1,8,2**32+5,5.5,'5',null,NaN,Infinity]) {
    assert.throws(()=>verify(ccw.with(3,h)),/invalid sweep index/)
  }
  for (const path of [[1,6,2],[1,2,6,5],[1,7,2,5]]) {
    assert.throws(()=>verify(path),/broken smooth cycle/)
  }
})

test('stale matching labels cannot authorize a gap inside the path or at closure',()=>{
  // Move h7 or h4 to a new vertex. Its true class is now a singleton.
  // With the old labels every sign still matches, so replay must also
  // check the actual vertex at each join.
  const interior=graph([1,0],[2,3],[0,3],[1,4])
  const closure=graph([1,0],[2,3],[4,3],[1,2])
  for (const [open,h] of [[interior,7],[closure,4]]) {
    assert.deepEqual(sweepPaths(open,turns,labels),[])
    assert.deepEqual(sweepPaths(open,turns,labels.with(h,h+1)),[])
    assert.throws(()=>checkSweepPath(open,turns,labels,ccw),/broken smooth cycle/)
  }
})
