// Closed, proper circular arcs with a common center. A ray shared
// by two arcs gives a point pair at distance |R1-R2|. A chain of
// target edge indices suffices, with no angles or rounded coordinates.
import assert from 'node:assert/strict'
import {surd} from './algebraic-audit-geometry.mjs'

const cross=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v
const start=c=>[c.ax,c.ay]
const end=c=>[c.bx,c.by]

export function concentricTrial(source,targets,r) {
  const {w,s,x,y,rr}=source
  const a=start(source),b=end(source)
  // Order rays on a single turn, cut at the source start.
  const half=u=>s*cross(a,u)>0n || (!cross(a,u) && dot(a,u)>0n)?0:1
  function compare(u,v) {
    const delta=half(u)-half(v)
    if (delta) return delta
    const d=s*cross(u,v)
    return d>0n?-1:d<0n?1:0
  }
  const spans=[]
  function add(lo,hi,index) {
    if (compare(hi,b)>0) hi=b
    if (compare(lo,hi)<0) spans.push({lo,hi,index})
  }
  for (const [index,{circle:t}] of targets.entries()) {
    if (!t || w*t.x!==x*t.w || w*t.y!==y*t.w) continue
    const A=rr*t.w*t.w,B=t.rr*w*w,C=(r*w*t.w)**2n
    const excess=A+B-C
    if (excess>0n && excess*excess>4n*A*B) continue
    const [lo,hi]=t.s===s?[start(t),end(t)]:[end(t),start(t)]
    if (compare(lo,hi)<0) add(lo,hi,index)
    else {
      add(a,hi,index)
      add(lo,b,index)
    }
  }
  spans.sort((p,q)=>compare(p.lo,q.lo)||compare(q.hi,p.hi))
  const chain=[]
  let cursor=a
  for (const {lo,hi,index} of spans) {
    if (compare(lo,cursor)>0) return null
    if (compare(cursor,hi)>=0) continue
    cursor=hi
    chain.push(index)
    if (!compare(cursor,b)) return {chain}
  }
  return null
}

// Replay without sorting or splitting the target intervals. The wedge
// from u to v in source direction s is closed. Equal boundary rays
// denote a single ray, antipodal ones a closed half-plane.
function inside(s,u,x,v) {
  const d=s*cross(u,v),left=s*cross(u,x)>=0n,right=s*cross(x,v)>=0n
  if (!d && dot(u,v)>0n) return !cross(u,x) && dot(u,x)>0n
  return d<0n?left||right:left&&right
}

export function verifyConcentric(source,targets,r,record) {
  const {chain}=record
  assert.deepEqual(record,{chain})
  assert.ok(source && Array.isArray(chain) && chain.length>0 &&
    chain.length<=2*targets.length,'invalid concentric chain')
  const {w,s,x,y,rr}=source
  let cursor=start(source)
  const finish=end(source)
  for (const [i,index] of chain.entries()) {
    assert.ok(Number.isSafeInteger(index) && index>=0 && index<targets.length,'invalid concentric target')
    const t=targets[index].circle
    assert.ok(t && t.x*w===t.w*x && t.y*w===t.w*y,'different arc centers')
    // Check the larger radius <= smaller radius + r.
    const A=rr*t.w*t.w,B=t.rr*w*w,h=r*w*t.w
    const [L,H]=A<B?[A,B]:[B,A]
    assert.ok(surd(L+h*h-H,2n*h,L)>=0,'unproved radial distance')
    const [u,v]=s===t.s?[start(t),end(t)]:[end(t),start(t)]
    assert.ok(inside(s,u,cursor,v) && (cross(cursor,v) || dot(cursor,v)<0n),
      'gap or stalled concentric chain')
    // Travel to the far tip in source order. Stop as soon as that
    // travel includes the source end, even when the target wraps.
    if (inside(s,cursor,finish,v)) {
      assert.equal(i+1,chain.length,'trailing concentric target')
      return
    }
    cursor=v
  }
  assert.fail('incomplete concentric chain')
}
