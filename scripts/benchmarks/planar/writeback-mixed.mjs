// Synthetic writeback test. Use the checkout's published SDK bridge.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const hash = data => createHash('sha256').update(data).digest('hex')
const digest = file => hash(readFileSync(file))
const lines = rows => rows.map(r => JSON.stringify(r)+'\n').join('')
const tolerance = 2e-7

// The rectangle's nearest edge lies on n.p = radius+gap where
// n = (a,b)/c. Tangent coordinates are chosen to yield binary endpoints.
export function *writebackCases() {
  const normals = [
    [3,4,5,[3.5,7,5.5,2.5]], [4,3,5,[4,3,7,5]],
    [5,12,13,[10.5,8,18.5,13.5]], [12,5,13,[9,18,14,19]],
    [7,24,25,[21.5,18,14.5,32.5]], [24,7,25,[16,32,23,30]],
  ]
  for (const [a,b,c,starts] of normals) {
    assert.equal(a*a+b*b,c*c)
    for (const x of [99_000_000,900_000_000]) {
      const ulp = 2**(Math.floor(Math.log2(x))-52)
      for (const ratio of [1,2,4,8,16,32,64,128]) {
        for (const part of [1,2,3]) {
          for (const [j,gap] of [0.5,1,1.5,2.5].entries()) {
            const h = starts[j], radius = c*ratio
            const u = (a*(radius+gap)-b*h)/c, v = (b*(radius+gap)+a*h)/c
            assert.ok(h>0 && h<2*c && Number.isInteger(2*u) && Number.isInteger(2*v))
            const cap = [[x-radius,x,0],[x+radius,x,1]]
            const box = [[0,0],[2*b,-2*a],[2*b+a,b-2*a],[a,b]].map(([i,k])=>[x+u+i,x+v+k,0])
            const distance = gap/2-part*ulp/16
            const clearance = gap-2*distance
            assert.equal(clearance,part*ulp/8)
            yield {id:[a,b,x,ratio,part,j].join('-'),clearance,
              request:{operation:'offset',distance,tolerance,contours:[cap,box]}}
          }
        }
      }
    }
  }
}

// An exact strict separating line also rules out a zero-area contact.
// All terms must round-trip on the integer grid, including native bulges.
const S = 1n<<64n
function integer(x) {
  const i = BigInt(x*Number(S))
  assert.equal(Number(i)/Number(S),x)
  return i
}
function positive(vertices,nx,ny,threshold,sign) {
  const project = ([x,y]) => (nx*x+ny*y-threshold)*sign
  return vertices.every(([x,y,k],i)=>{
    const [u,v] = vertices[(i+1)%vertices.length]
    const a = project([x,y]), b = project([u,v])
    if (a<=0n || b<=0n) return false
    if (!k) return true
    // The projected rational quadratic has Bernstein coefficients
    // a*(1+k²), m/2 and b*(1+k²) before positive normalization.
    const m = (a+b)*(S*S-k*k)+2n*k*S*sign*(nx*(v-y)-ny*(u-x))
    return m>=0n || m*m<4n*a*b*(S*S+k*k)**2n
  })
}
export function separator(contours) {
  const [cap,box] = contours.map(c=>c.vertices.map(v=>v.map(integer))).sort((a,b)=>a.length-b.length)
  // Try normals of the emitted straight sides. A failed search is
  // inconclusive and never credited, even if CGAL reports empty area.
  for (const [i,[x,y,k]] of box.entries()) {
    if (k) continue
    const [u,v] = box[(i+1)%box.length]
    const nx = y-v, ny = u-x, p = nx*x+ny*y
    if (cap.some(([a,b])=>a*nx+b*ny>=p)) continue
    for (let bits=64n; bits<=112n; bits+=2n) {
      const threshold = p-(1n<<bits)
      if (positive(box,nx,ny,threshold,1n) && positive(cap,nx,ny,threshold,-1n)) {
        return [nx,ny,threshold].map(String)
      }
    }
  }
  return null
}

function references(exe,inputs) {
  const answers = new Map()
  for (let i=0; i<inputs.length; i+=48) {
    const batch = inputs.slice(i,i+48)
    const child = spawnSync(exe,[],{input:lines(batch),encoding:'utf8',
      windowsHide:true,maxBuffer:16*1024*1024,timeout:120000})
    const rows = child.stdout?.trim().split(/\r?\n/)
    if (child.error || child.status!==0 || rows?.length!==batch.length) continue
    for (const [j,text] of rows.entries()) {
      let r
      try { r=JSON.parse(text) } catch { continue }
      if (r.id===batch[j].id) answers.set(r.id,r)
    }
  }
  return answers
}

async function main() {
  assert.equal(process.argv.length,3,'Supply a new report filename')
  assert.ok(process.env.KJDRAW_CGAL,'Set KJDRAW_CGAL to the standalone CGAL executable')
  const exe = resolve(process.env.KJDRAW_CGAL)
  const sdk = resolve('packages/kjdraw-sdk/src')
  const adapter = resolve(sdk,'geometry/contour-wasm.js')
  const wasm = resolve(sdk,'assets/kjcontour.wasm')
  const wasmSha256=digest(wasm), adapterSha256=digest(adapter), oracleSha256=digest(exe)
  const {runContourWasm} = await import(pathToFileURL(adapter).href)
  const inputs = [...writebackCases()]
  assert.equal(new Set(inputs.map(r=>r.id)).size,1152)
  const fixturesSha256 = hash(lines(inputs.map(f=>f.request)))
  assert.equal(fixturesSha256,'9cd1dd67ac93b327ac898ccb95ec3b50ecd896b78d4de79419affa8a8c940335')
  const rows=[], queries=[]
  for (const f of inputs) {
    const row={...f}
    rows.push(row)
    try { row.engine=await runContourWasm(f.request) }
    catch(e) {
      row.status=e.details?.status==='refused'||e.message.startsWith('Contour operation refused:')?'refused':'engine_error'
      row.reason=e.message
      continue
    }
    const {contours}=row.engine
    if (!Array.isArray(contours)||contours.length!==2||contours.some(r=>r.hole!==false||
        !(r.area>0)||!r.vertices?.some(v=>v[2]!==0))) {
      row.status='silent_wrong'
      row.reason='Expected two nonempty outer rings with native arcs'
      continue
    }
    try { row.separator=separator(contours) }
    catch(e) { row.separator=null;row.reason=e.message }
    queries.push({id:f.id,operation:'intersection',contours:contours.map(r=>r.vertices),tolerance})
  }
  const answers=references(exe,queries)
  const summary={checked:0,refused:0,silent_wrong:0,engine_error:0,oracle_unresolved:0,separation_unproven:0}
  for (const row of rows) {
    if (!row.status) {
      const r=row.oracle=answers.get(row.id)
      if (!r?.ok || !Number.isInteger(r.exteriors) || !Array.isArray(r.contours)) row.status='oracle_unresolved'
      else if (r.exteriors>0 || r.contours.length>0 || r.area>0) row.status='silent_wrong'
      else if (r.exteriors!==0 || r.holes!==0 || r.area!==0) row.status='oracle_unresolved'
      else row.status=row.separator?'checked':'separation_unproven'
    }
    summary[row.status]++
  }
  assert.equal(digest(wasm),wasmSha256)
  assert.equal(digest(adapter),adapterSha256)
  assert.equal(digest(exe),oracleSha256)
  const report={schema:'kjdraw.geometry.writeback-mixed.v1',node:process.version,
    fixturesSha256,wasmSha256,adapterSha256,oracleSha256,summary,rows}
  writeFileSync(process.argv[2],JSON.stringify(report)+'\n',{flag:'wx'})
  console.log({fixturesSha256,wasmSha256,oracleSha256,summary})
  process.exitCode=Number(summary.checked!==inputs.length)
}

if (process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) {
  try { await main() } catch(e) { console.error(e.message);process.exitCode=2 }
}
