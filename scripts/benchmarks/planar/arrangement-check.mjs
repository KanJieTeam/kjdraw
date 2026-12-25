// CGAL has already separated repeated exact vertices before output. It can
// still round two distinct algebraic endpoints onto one binary64 coordinate.
import assert from 'node:assert/strict'
import {judge} from './mixed-check.mjs'
import {certifyPlanarBoolean} from '../../../packages/kjdraw-sdk/src/planar-contours.js'

export function oracleIssue(request,answer) {
  return judge(request,answer,answer).errors.oracle
}

// Rotating 45 degrees and scaling by sqrt(2) changes CGAL's vertical split
// locations. Every input here lies on a dyadic grid. Verify the transform by
// reversing each operation exactly (not just a rounded final round trip).
function add(a,b) {
  const s=a+b, t=s-a
  assert.equal((a-(s-t))+(b-t),0,'inexact oracle change of frame')
  return s
}

export function rotatedRequest({oracle,origin}) {
  return {...oracle,contours:oracle.contours.map(ring=>ring.map(([x,y,k])=>{
    const u=add(x,-origin),v=add(y,origin)
    const a=add(u,-v),b=add(u,v)
    assert.ok((a+b)/2===u && (b-a)/2===v)
    return [a,b,k]
  }))}
}

export function restoredReference(f,raw,rotated) {
  if(!raw?.ok || !rotated?.ok || raw.id!==f.oracle.id || rotated.id!==raw.id ||
    ['exteriors','holes','cgalComponents'].some(key=>raw[key]!==rotated[key])) return null
  const area=rotated.area/2
  if(!Number.isFinite(area) || !(Math.abs(raw.area-area)<=
    128*Number.EPSILON*Math.max(1,area,raw.area))) return null
  const contours=rotated.contours.map(({hole,vertices})=>({hole,vertices:vertices.map(([a,b,k])=>
    [(a+b)/2+f.origin,(b-a)/2-f.origin,k])}))
  const ref={id:raw.id,ok:true,exteriors:raw.exteriors,holes:raw.holes,
    cgalComponents:raw.cgalComponents,area,contours}
  return oracleIssue(f.oracle,ref)?null:ref
}

const key=([x,y])=>x+','+y
function shared(a,b) {
  const first=new Set(a.map(key))
  return b.map(key).filter(k=>first.has(k))
}

// Point contacts can be walked as exterior/holes or as separate lobes.
// Match the entire directed edge multiset before accepting a different walk.
// No CGAL edge is discarded, reversed, snapped or newly constructed.
export function regroup(reference,contours) {
  const edges=new Map(),nodes=new Set()
  let count=0
  const label=(v,i)=>key(v[i])+'>'+key(v[(i+1)%v.length])
  for(const {vertices} of reference.contours) {
    for(const [i,p] of vertices.entries()) {
      const id=label(vertices,i)
      if(edges.has(id)) return null
      nodes.add(key(p))
      edges.set(id,p)
      count++
    }
  }
  if(nodes.size===count) return null
  const rings=[]
  for(const {vertices,hole} of contours) {
    const walk=[]
    for(let i=0;i<vertices.length;i++) {
      const id=label(vertices,i), original=edges.get(id)
      if(!original || Math.sign(original[2])!==Math.sign(vertices[i][2])) return null
      if(Math.abs(original[2]-vertices[i][2])>8*Number.EPSILON) return null
      edges.delete(id)
      walk.push(original)
    }
    rings.push({vertices:walk,hole})
  }
  if(edges.size) return null
  const holes=rings.filter(c=>c.hole).length
  return {...reference,contours:rings,exteriors:rings.length-holes,holes}
}

// A native semicircle may meet another cycle at its interior midpoint.
// Expand the *walk labels* for reference matching only. Require the exact
// midpoint to be a shared CGAL node. The actual arcs still have to pass
// both the exact cell checker and the original unsplit geometric checks.
function matchImplicitContacts(reference,contours) {
  const sharedNodes=new Map(),seen=new Set()
  for(const {vertices} of reference.contours)for(const v of vertices) {
    if(seen.has(key(v)))sharedNodes.set(key(v),v)
    seen.add(key(v))
  }
  if(!sharedNodes.size)return null
  // The comparison corpus is dyadic. Decline any off-grid coordinate.
  const lift=x=>Number.isInteger(x*2**64)?BigInt(x*2**64):null
  let split=0
  const labels=contours.map(({hole,vertices:v})=>({hole,vertices:v.flatMap((p,i)=>{
    const [x,y,k]=p, [u,w]=v[(i+1)%v.length]
    if(Math.abs(k)!==1)return [p]
    const node=sharedNodes.get(key([(x+u+k*(w-y))/2,(y+w-k*(u-x))/2]))
    if(!node)return [p]
    const grid=[x,y,u,w,node[0],node[1]].map(lift)
    if(grid.includes(null))return [p]
    const [a,b,c,d,m,n]=grid, s=BigInt(k)
    if(2n*m!==a+c+s*(d-b)||2n*n!==b+d-s*(c-a))return [p]
    split++
    const h=k*Math.tan(Math.PI/8)
    return [[x,y,h],[node[0],node[1],h]]
  })}))
  return split?regroup(reference,labels):null
}

export function assess(f,reference,engine) {
  const ring=vertices=>({closed:true,vertices:vertices.map(([x,y,k])=>({point:[x,y,0],bulge:k}))})
  const certify=()=>certifyPlanarBoolean({
    operation:f.request.operation, tolerance:f.request.tolerance,
    contours:f.request.contours.map(ring),
  },engine.contours.map(({vertices,hole})=>({...ring(vertices),hole})))
  let verdict=judge(f.oracle,reference,engine,certify)
  if(verdict.errors.oracle) return {status:'oracle_unresolved',...verdict}
  if(engine.refusal) return {status:'refused',...verdict}
  if(engine.error) return {status:'engine_error',...verdict}
  if(verdict.errors.mismatch?.includes('topology')) {
    const direct=regroup(reference,engine.contours)
    const alternate=direct || (certify().status==='verified_exact' && matchImplicitContacts(reference,engine.contours))
    if(alternate) {
      const result=judge(f.oracle,alternate,engine,certify)
      if(!Object.keys(result.errors).length) verdict={...result,rawMismatch:verdict.errors.mismatch,
        representation:direct?'all directed edges regrouped at shared exact vertices':
          'all directed edges regrouped at exact semicircle midpoints'}
    }
  }
  // A nonzero gap may be smaller than the distance-check budget. An exact
  // shared vertex joins two components even when all distance probes pass.
  if(!verdict.errors.engine && f.request.operation==='union' &&
     /^(arc-arc|line-line|arc-line)-(near-)?gap$/.test(f.family) &&
     reference.cgalComponents===2 && engine.contours.length===2) {
    const nodes=shared(...engine.contours.map(c=>c.vertices))
    if(nodes.length) {
      verdict.contacts=nodes
      verdict.errors.mismatch??=[]
      verdict.errors.mismatch.push('positive gap closed')
    }
  }
  return {status:Object.keys(verdict.errors).length?'silent_wrong':'verified_checked',...verdict}
}
