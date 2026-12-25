// Independent strict nesting witnesses for the "below" offset-directions
// family. This proof uses the emitted coordinates, without CGAL or clipping.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const S=1n<<96n
const abs=x=>x<0n?-x:x
function lift(x) {
  if(x===0)return 0n
  assert.ok(Number.isInteger(x*Number(S)),'coordinate outside exact grid')
  const i=BigInt(x*Number(S))
  assert.equal(Number(i)/Number(S),x,'coordinate outside exact grid')
  return i
}
const cross=(x,y,u,v)=>x*v-y*u

// The unnormalized directed support of a bulge arc is
// A(1+k²)(1-t)² + M(1-t)t + B(1+k²)t² on the positive denominator
// 1+k²(1-2t)². All terms below clear k's common denominator S.
function middle(a,b,A,B,nx,ny) {
  const [x,y,k]=a,[u,v]=b
  return (A+B)*(S*S-k*k)+2n*k*S*(nx*(v-y)-ny*(u-x))
}
function strict(a,b,A,B,nx,ny) {
  if(A<=0n || B<=0n)return false
  const k=a[2]
  if(!k)return true
  const m=middle(a,b,A,B,nx,ny)
  return m>=0n || m*m<4n*A*B*(S*S+k*k)**2n
}

// Orient CCW without trusting the approximate reported area. A strictly
// convex chord polygon and outward minor arcs enclose the chord polygon.
// Check that each arc stays in its own open angular wedge about the mean
// of the vertices, excluding both endpoints. This also proves simplicity.
function boundary(ring) {
  const {vertices:v,hole,closed}=ring
  assert.ok(closed===true && typeof hole==='boolean' && v.length>=3)
  const verts=v.map(({point:[x,y,z],bulge:k=0},i)=>{
    assert.equal(z,0)
    return [lift(x),lift(y),lift(hole?-(v[(i+v.length-1)%v.length].bulge??0):k)]
  })
  if(hole)verts.reverse()
  const n=BigInt(verts.length)
  const sx=verts.reduce((s,p)=>s+p[0],0n),sy=verts.reduce((s,p)=>s+p[1],0n)
  const supports=[]
  for(const [i,a] of verts.entries()){
    const j=(i+1)%verts.length,b=verts[j],[x,y,k]=a,[u,w]=b
    assert.ok(k>=0n && k<=S,'inward or major arc')
    const nx=y-w,ny=u-x,p=nx*x+ny*y
    for(const [l,[tx,ty]] of verts.entries()){
      if(l!==i && l!==j)assert.ok(nx*tx+ny*ty>p,'nonconvex chord polygon')
    }
    const rx=n*x-sx,ry=n*y-sy,tx=n*u-sx,ty=n*w-sy
    assert.ok(cross(rx,ry,tx,ty)>0n,'empty wedge')
    if(k){
      const A=cross(rx,ry,u-x,w-y),B=cross(x-u,y-w,tx,ty)
      assert.ok(A>0n && B>0n)
      assert.ok(middle(a,b,0n,A,-ry,rx)>=0n && middle(a,b,B,0n,ty,-tx)>=0n,
        'arc escapes chord wedge')
    }
    supports.push([nx,ny,p])
  }
  return {verts,supports,hole}
}

function encloses(outer,inner,margin) {
  for(const [nx,ny,p] of outer.supports) {
    // L1 dominates L2, so a positive margin here implies at least
    // margin/S Euclidean clearance from this entire supporting line.
    const shift=p+margin*(abs(nx)+abs(ny))
    const f=([x,y])=>nx*x+ny*y-shift
    for(const [i,a] of inner.verts.entries()){
      const b=inner.verts[(i+1)%inner.verts.length]
      if(!strict(a,b,f(a),f(b),nx,ny))return false
    }
  }
  return true
}

export function certifyNested(contours) {
  assert.ok(contours.length>=2,'expected nested contours')
  const order=contours.map((_,i)=>i).sort((i,j)=>Math.abs(contours[j].area)-Math.abs(contours[i].area))
  const rings=order.map(i=>boundary(contours[i]))
  const pairs=[]
  for(const [i,inner] of rings.entries()){
    assert.equal(inner.hole,Boolean(i%2),'unexpected role')
    if(!i)continue
    const outer=rings[i-1]
    assert.ok(encloses(outer,inner,0n),'strict containment not certified')
    // The endpoint tests above establish strict separation even when
    // the optional quantitative bound falls below the fixed grid.
    let lo=-1,hi=97
    while(hi-lo>1){
      const mid=Math.floor((hi+lo)/2)
      if(encloses(outer,inner,1n<<BigInt(mid)))lo=mid
      else hi=mid
    }
    pairs.push({outer:order[i-1],inner:order[i],clearancePower:lo<0?null:lo-96})
  }
  return pairs
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const [input,dest]=process.argv.slice(2)
  assert.ok(input && dest,'Supply an offset-directions report and a new output file')
  const wasm=resolve('packages/kjdraw-sdk/src/assets/kjcontour.wasm')
  const sdk=resolve('packages/kjdraw-sdk/src/planar-contours.js')
  const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
  const wasmSha256=hash(wasm),sdkSha256=hash(sdk),inputSha256=hash(input)
  const report=JSON.parse(readFileSync(input,'utf8'))
  assert.equal(report.schema,'kjdraw.offset-directions.v1')
  assert.equal(report.wasmSha256,wasmSha256)
  const {computePlanarContours}=await import(pathToFileURL(sdk).href)
  const summary={},rows=[]
  for(const [index,f] of report.rows.entries()){
    if(f.group!=='below')continue
    const frame=Math.abs(f.request.contours[0].vertices[0].point[0])>1e6?'world':'local'
    const group=summary[frame]??={checked:0,refused:0,unproven:0,pairs:0}
    const row={index,frame}
    rows.push(row)
    let out
    try {out=await computePlanarContours(f.request)}
    catch(e) {
      if(e.details?.status!=='refused' && !e.message.startsWith('Contour operation refused:'))throw e
      assert.equal(f.status,'refused')
      row.status='refused';row.reason=e.message;group.refused++
      continue
    }
    row.contours=out.contours
    try {
      assert.equal(f.status,'checked')
      assert.equal(out.contours.length,f.count)
      row.pairs=certifyNested(out.contours)
      row.status='checked'
      group.checked++
      group.pairs+=row.pairs.length
    } catch(e){
      row.status='unproven'
      row.reason=e.message
      group.unproven++
    }
  }
  assert.equal(rows.length,480)
  assert.equal(hash(wasm),wasmSha256)
  assert.equal(hash(sdk),sdkSha256)
  assert.equal(hash(input),inputSha256)
  writeFileSync(dest,JSON.stringify({schema:'kjdraw.offset-clearance.v1',wasmSha256,sdkSha256,
    inputSha256,summary,rows})+'\n',{flag:'wx'})
  console.log(summary)
  console.log([...new Set(rows.filter(r=>r.status==='unproven').map(r=>r.reason))])
  if(rows.some(r=>r.status!=='checked'))process.exitCode=1
}
