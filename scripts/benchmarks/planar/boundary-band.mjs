// Directed proof only. No geometry helper or floating point sampling.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {arrangementCases} from './arrangement-cases.mjs'

// Sufficient bound on the directed distance from an emitted line/arc
// boundary to the combined input boundaries. No set-equality claim.
function dyadic(x) {
  if (!Number.isFinite(x)) throw Error('Nonfinite coordinate')
  if (!x) return [0n,0]
  const data=new DataView(new ArrayBuffer(8))
  data.setFloat64(0,Math.abs(x))
  const b=data.getBigUint64(0), exp=Number(b>>52n)
  let m=(b&((1n<<52n)-1n))|(exp?1n<<52n:0n), e=(exp||1)-1075
  while (!(m&1n)) {m>>=1n;e++}
  return [x<0?-m:m,e]
}
function ratio(k) {
  const [m,e]=dyadic(k)
  return [m<<BigInt(Math.max(0,e)),1n<<BigInt(Math.max(0,-e))]
}
const two=(x,y)=>x.map((v,i)=>v+y[i])
const sub=(x,y)=>x.map((v,i)=>v-y[i])
const mul=(x,q)=>x.map(v=>v*q)
function product(x,y) {
  const z=Array(x.length+y.length-1).fill(0n)
  for(let i=0;i<x.length;i++)for(let j=0;j<y.length;j++)z[i+j]+=x[i]*y[j]
  return z
}
const sq=x=>product(x,x)
const nonnegative=x=>x.every(v=>v>=0n)
const len2=(x,y)=>two(sq(x),sq(y))

// Homogeneous control points. Coefficients multiply t^i(1-t)^(2-i)
// directly, i.e. include the binomial factor. All minor-arc weights
// are nonnegative, and the denominator is positive even at k=±1.
function curve([x,y,m,n],[a,b]) {
  const w=n*n+m*m, u=n*n-m*m, v=2n*m*n
  return [[x*w,u*(x+a)+v*(b-y),a*w],
    [y*w,u*(y+b)-v*(a-x),b*w],[w,2n*u,w]]
}
function split(row,right) {
  let [a,b,c]=row
  if(right)[a,c]=[c,a]
  return [4n*a,4n*a+2n*b,a+b+c]
}

// For lines prove projection and cross²<=eps²*chord². For arcs
// prove angular sector and radial interval. The endpoint disks
// are sufficient witnesses even outside the sector.
function witness([x,y,m,n],[u,v],eps) {
  const dx=u-x,dy=v-y
  if(dx===0n && dy===0n) throw Error('Zero chord')
  const s=m<0n?-1n:1n, w=4n*m*n*s, z=(n*n-m*m)*s
  const cx=(u+x)*w/2n-z*dy,cy=(v+y)*w/2n+z*dx
  const ax=w*x-cx,ay=w*y-cy,bx=w*u-cx,by=w*v-cy
  const R=ax*ax+ay*ay, E=eps*eps*w*w
  return ([X,Y,W],e2)=>{
    const A=sub(X,mul(W,x)),B=sub(Y,mul(W,y))
    if (!m) {
      const dot=two(mul(A,dx),mul(B,dy)),r=dx*dx+dy*dy
      if (nonnegative(dot)&&nonnegative(sub(mul(W,r),dot))
        && nonnegative(sub(mul(e2,r),sq(sub(mul(A,dy),mul(B,dx))))))return true
    } else {
      const U=sub(mul(X,w),mul(W,cx)),V=sub(mul(Y,w),mul(W,cy))
      if (nonnegative(sub(mul(V,s*ax),mul(U,s*ay))) &&
          nonnegative(sub(mul(U,s*by),mul(V,s*bx)))) {
        // For projected radius d and target r, enforce
        // (d²-r²-e²)² <= 4e²r². This implies |d-r| <= e.
        const WW=sq(W)
        if(nonnegative(sub(mul(sq(WW),4n*E*R),sq(sub(len2(U,V),mul(WW,R+E))))))return true
      }
    }
    return nonnegative(sub(e2,len2(A,B))) ||
      nonnegative(sub(e2,len2(sub(X,mul(W,u)),sub(Y,mul(W,v)))))
  }
}

export function coverage(sources,outputs,budget) {
  if(!Number.isFinite(budget)||budget<=0)throw Error('Invalid budget')
  for (const group of [sources,outputs]) {
    if(!Array.isArray(group))throw Error('Expected array of rings')
    let size=0
    for(const ring of group) {
      if(!Array.isArray(ring)||ring.length<2)throw Error('Invalid ring')
      size+=ring.length
      if(size>128)throw Error('Edge budget exceeded')
      const keys=new Set()
      for(const vertex of ring) {
        if(!Array.isArray(vertex)||vertex.length!==3||!vertex.every(Number.isFinite))throw Error('Invalid vertex')
        keys.add(vertex[0]+','+vertex[1])
      }
      if(keys.size!==ring.length)throw Error('Repeated vertex')
      if(ring.length===2 && ring[0][2]===-ring[1][2])throw Error('Doubled edge')
    }
  }
  if(!sources.length||!outputs.length)return {status:'unverified',reason:'empty boundary'}
  const map=new Map()
  let exponent=0
  for (const v of [budget,...[...sources,...outputs].flatMap(r=>r.flatMap(([x,y])=>[x,y]))]) {
    const pair=dyadic(v)
    map.set(v,pair); exponent=Math.min(exponent,pair[1])
  }
  function lift(v){const [m,e]=map.get(v);return m<<BigInt(e-exponent)}
  function edges(ring,fn){
    if(ring.length<2)throw Error('Invalid ring')
    const q=ring.map(([x,y,k])=>{
      if(!Number.isFinite(k)||Math.abs(k)>1)throw Error('Minor arcs required')
      return [lift(x),lift(y),...ratio(k)]
    })
    return q.map((p,i)=>fn(p,q[(i+1)%q.length]))
  }
  let visits=0,pieces=0,depth=0
  const tol=lift(budget)
  const references=sources.flatMap(r=>edges(r,(a,b)=>witness(a,b,tol)))
  const production=outputs.flatMap(r=>edges(r,curve))
  function cover(C,n) {
    if (++visits>32768)return false
    depth=Math.max(depth,n)
    const e2=mul(sq(C[2]),tol*tol)
    for (const viable of references) if(viable(C,e2)) {pieces++;return true}
    if(n>=64)return false
    return cover(C.map(r=>split(r,false)),n+1) && cover(C.map(r=>split(r,true)),n+1)
  }
  const ok=production.every(c=>cover(c,0))
  return {status:ok?'bounded':'unverified',...(ok?{bound:budget}:{}),visits,pieces,depth}
}

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const requests=[...arrangementCases()].map(x=>x.request)
const fixturesSha256=hash(requests.map(r=>JSON.stringify(r)+'\n').join(''))
export function measure(data,exact) {
  assert.equal(data.schema,'kjdraw.geometry.arrangement.v1')
  assert.equal(exact.schema,'kjdraw.exact-arrangement.v1')
  const report=data.reports.find(r=>r.name==='kjdraw')
  assert.ok(report)
  assert.match(report.wasmSha256,/^[a-f0-9]{64}$/)
  assert.equal(report.wasmSha256,exact.hashes['assets/kjcontour.wasm'],'mixed WASM builds')
  assert.equal(data.fixturesSha256,fixturesSha256,'fixture hash mismatch')
  if(exact.fixturesSha256!==undefined)assert.equal(exact.fixturesSha256,fixturesSha256)
  assert.deepEqual(data.inputs,requests,'case order or input changed')
  assert.equal(report.rows.length,requests.length)
  assert.equal(exact.rows.length,requests.length)
  const summary={total:requests.length,exactTrack:0,refused:0,bounded:0,unverified:0,acceptedControl:0}
  const rows=[]
  for(const [i,req] of requests.entries()) {
    const {id,operation,contours,tolerance}=req
    const run=report.rows[i],entry=exact.rows[i]
    assert.equal(run.id,id)
    assert.equal(entry.id,id)
    assert.equal(run.operation,operation)
    if(run.status==='refused') {
      assert.ok(entry.refusal)
      summary.refused++
      rows.push({id,status:'refused'})
      continue
    }
    assert.equal(run.status,'verified_checked','unsuccessful CGAL comparison')
    if(entry.proof.status==='verified_exact') {
      summary.exactTrack++
      continue
    }
    assert.equal(entry.proof.status,'unverified')
    const output=run.engine.contours.map(c=>c.vertices)
    const result=coverage(contours,output,tolerance)
    summary[result.status]++
    const wrong=output.map(r=>r.map(([x,y,k])=>[x+1/64,y+1/32,k]))
    const control=coverage(contours,wrong,tolerance)
    if(control.status==='bounded')summary.acceptedControl++
    rows.push({id,...result,control:control.status})
  }
  return {wasmSha256:report.wasmSha256,summary,rows}
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.equal(process.argv.length,3,'Supply a new JSON report path')
  const load=prefix=>{
    const files=['ARRANGEMENT_REPORT','EXACT_REPORT'].map(s=>{
      const name='KJDRAW_'+prefix+s
      assert.ok(process.env[name],'Set '+name)
      return readFileSync(process.env[name])
    })
    const check=measure(...files.map(bytes=>JSON.parse(bytes.toString('utf8'))))
    const {refused,unverified,acceptedControl}=check.summary
    if(refused+unverified+acceptedControl)process.exitCode=1
    console.log(prefix||'CURRENT',check.summary)
    return {...check,arrangementSha256:hash(files[0]),exactSha256:hash(files[1])}
  }
  const result={schema:'kjdraw.geometry.boundary-band.v1',node:process.version,
    fixturesSha256,scriptSha256:hash(readFileSync(new URL(import.meta.url))),
    scope:'output boundary to combined source boundaries only',current:load('')}
  if(process.env.KJDRAW_PREVIOUS_ARRANGEMENT_REPORT || process.env.KJDRAW_PREVIOUS_EXACT_REPORT)
    result.previous=load('PREVIOUS_')
  writeFileSync(process.argv[2],JSON.stringify(result,null,2)+'\n',{flag:'wx'})
}
