// An independent representability analysis for the fixed binary64
// arrangement challenges. No SDK, WASM, clipping or trigonometry.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {arrangementCases} from './arrangement-cases.mjs'

const fixed='d3039f7e97c5ba961ec11b247aa42115688e84774163f88c9b8b60212ac3bb0b'
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const fixtures=[...arrangementCases()]
assert.equal(hash(fixtures.map(f=>JSON.stringify(f.request)+'\n').join('')),fixed)
const Q=2**25
function lattice(x) {
  const scaled=x*Q
  assert.ok(Number.isSafeInteger(scaled) && scaled/Q===x)
  return BigInt(scaled)
}
function root(n) {
  assert.ok(n>0n)
  let a=0n,b=1n
  while (b*b<=n) b*=2n
  while (b-a>1n) {
    const c=(a+b)>>1n
    if(c*c<=n) a=c
    else b=c
  }
  return a
}

// Both supports change at a transverse crossing. In each of the three
// regularized operations a noncollinear corner survives. A finite chain
// of lines and arcs needs a vertex at that corner.
function crossing(radius,offset,half=false) {
  assert.ok(radius>0n && offset>0n && offset<radius)
  const n=radius*radius-offset*offset, t=root(n)
  assert.ok(t*t<n && n<(t+1n)*(t+1n))
  return {kind:'irrational_vertex',radicand:String(n),floorRoot:String(t),
    divisor:half?2*Q:Q}
}

// On one circle a rational bulge k makes the half-turn rotation
// ((1-k²)/(1+k²),2k/(1+k²)) rational. Products stay rational, including
// major arcs. A nonsquare sin²(theta/2) rules out every finite subdivision.
function sweep(dot,rr,articulation=false) {
  const n=rr-dot,d=2n*rr
  assert.ok(0n<n && n<d)
  const t=root(n*d)
  assert.ok(t*t<n*d && n*d<(t+1n)*(t+1n))
  return {kind:articulation?'simple_ring_sweep':'irrational_sweep',
    halfSineSquared:[String(n),String(d)],floorRootProduct:String(t)}
}

function classify(f) {
  const {family,scale:s,origin,oracle:{operation:op,contours:[a,b]}}=f
  const S=lattice(s), O=lattice(origin)
  const x=p=>lattice(p[0])-O, y=p=>lattice(p[1])+O
  if(family==='four-events') {
    assert.equal(x(a[1]),4n*S)
    assert.ok(y(b[0])<0n && y(b[2])>4n*S)
    return crossing(x(a[1]),x(b[1]))
  }
  if(['arc-line-cross','arc-line-near-cross'].includes(family)) {
    const r=x(a[1]),h=y(b[0])
    assert.ok(r*r-h*h<x(b[1])**2n)
    return crossing(r,h)
  }
  if(['arc-arc-cross','arc-arc-near-cross'].includes(family)) {
    assert.equal(x(a[1]),x(b[1]))
    return crossing(2n*x(a[1]),y(b[1]),true)
  }
  if(['notch-cross','notch-line-cross','notch-line-near-cross'].includes(family)) {
    const r=(x(a[3])-x(a[4]))/2n
    assert.equal(r,S)
    assert.ok(x(b[0])<x(a[0]) && x(b[1])>x(a[1]))
    return crossing(r,y(a[3])-y(b[0]))
  }
  if(family==='quarter-shared') return sweep(0n,1n)
  if((family==='subarc' && op==='difference') ||
     (family==='opposite-subarc' && op==='union')) {
    const r=x(a[1])
    assert.equal(x(b[1])**2n+y(b[1])**2n,r*r)
    // A diameter endpoint and its nearest cap endpoint delimit a
    // surviving circular piece with cos(theta)=4/5.
    return sweep(r*x(b[1]),r*r)
  }
  if(family==='notch-touch' && op==='intersection') {
    // At y=2 each notch touches the lower boundary. Deleting that
    // contact separates the lobes to the left and right. A simple
    // cycle cannot visit both lobes via the same articulation twice.
    assert.equal(y(a[3])-y(b[0]),S)
    return sweep(0n,1n,true)
  }
  if(family==='comb-touch' && op==='union') {
    // The separating horizontal line meets A only at the four tooth tips.
    assert.equal(y(b[0]),5n*S)
    for(let i=4;i<20;i+=4) {
      assert.equal(a[i][2],1)
      assert.equal(y(a[i])+(x(a[i])-x(a[i+1]))/2n,y(b[0]))
    }
    return {kind:'exact_witness',witness:[{hole:false,vertices:a},{hole:false,vertices:b}]}
  }
  if(family==='two-pinches' && op==='difference') {
    // The radius-two disk centred at (0,2) is contained in the upper
    // half of the radius-four disk. Reversing it yields a touching hole.
    assert.equal(y(b[0]),x(b[1]))
    assert.equal(x(a[1]),2n*x(b[1]))
    return {kind:'exact_witness',witness:[{hole:false,vertices:a},
      {hole:true,vertices:b.map(([x,y,k])=>[x,y,-k])}]}
  }
}

export function analyze(data,exact) {
  assert.equal(data.schema,'kjdraw.geometry.arrangement.v1')
  assert.equal(exact.schema,'kjdraw.exact-arrangement.v1')
  assert.equal(data.fixturesSha256,fixed)
  assert.equal(exact.fixturesSha256,fixed)
  const report=data.reports.find(r=>r.name==='kjdraw')
  assert.equal(report.wasmSha256,exact.hashes['assets/kjcontour.wasm'])
  assert.equal(report.rows.length,fixtures.length)
  assert.equal(exact.rows.length,fixtures.length)
  assert.deepEqual(data.inputs,fixtures.map(f=>f.request))
  const rows=[],summary={}
  for(const [i,f] of fixtures.entries()) {
    const run=report.rows[i], entry=exact.rows[i]
    assert.equal(run.id,f.id)
    assert.equal(entry.id,f.id)
    const proof=classify(f)
    const status=entry.proof?.status??'refused'
    if(!proof) {
      assert.equal(status,'verified_exact','new family outside the proof set: '+f.id)
      continue
    }
    if(proof.kind!=='exact_witness')assert.notEqual(status,'verified_exact',f.id)
    const counts=summary[proof.kind]??={total:0,verified_exact:0,unverified:0,refused:0}
    assert.ok(['verified_exact','unverified','refused'].includes(status))
    counts.total++
    counts[status]++
    rows.push({id:f.id,status,...proof})
  }
  assert.equal(rows.length,512)
  return {wasmSha256:report.wasmSha256,summary,rows}
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.equal(process.argv.length,3,'Supply a new report path')
  const files=['KJDRAW_ARRANGEMENT_REPORT','KJDRAW_EXACT_REPORT'].map(name=>{
    assert.ok(process.env[name],'Set '+name)
    return readFileSync(process.env[name])
  })
  const result=analyze(...files.map(f=>JSON.parse(f.toString('utf8'))))
  writeFileSync(process.argv[2],JSON.stringify({
    schema:'kjdraw.geometry.representability.v1',fixturesSha256:fixed,
    arrangementSha256:hash(files[0]),exactSha256:hash(files[1]),...result,
  },null,2)+'\n',{flag:'wx'})
  console.log(result.summary)
}
