// Extension to one near-contact pair plus a remote island or three pairs.
// Run from the root of a checkout with a built WASM.
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {separator,writebackCases} from './writeback-mixed.mjs'

const width=16384, hash=bytes=>createHash('sha256').update(bytes).digest('hex')
export function *multiCases() {
  for (const {id,clearance,request} of writebackCases()) {
    const [cap]=request.contours
    const origin=cap[0][1]
    const moved=dx=>request.contours.map(vs=>vs.map(([x,y,k])=>[x+dx,y,k]))
    yield {id:id+'-third',family:'third',clearance,origin,
      request:{...request,contours:[...request.contours,cap.map(([x,y,k])=>[x+width,y,k])]}}
    yield {id:id+'-three',family:'three',clearance,origin,
      request:{...request,contours:[...request.contours,...moved(width),...moved(2*width)]}}
  }
}

// Strict separation between groups follows from the chord sagitta bound
// |bulge|*length/2 for minor arcs. Compare doubled integer coordinates.
const scale=2**64
const exact=x=>{
  const v=BigInt(x*scale)
  assert.equal(Number(v)/scale,x)
  return v
}
const abs=x=>x<0n?-x:x
export function prove(f,contours) {
  const groups=Array.from({length:f.family==='third'?2:3},()=>[])
  if (contours.length!==f.request.contours.length) throw Error('changed ring count')
  for (const ring of contours) {
    if (ring.hole!==false || !(ring.area>0) || !ring.vertices.some(v=>v[2]!==0)) throw Error('invalid ring')
    const slot=Math.round((ring.vertices[0][0]-f.origin)/width)
    if (!groups[slot]) throw Error('misplaced ring')
    groups[slot].push(ring)
    const mid=exact(f.origin+slot*width)
    for (const [i,[x,y,k]] of ring.vertices.entries()) {
      if (!(Math.abs(k)<=1)) throw Error('major arc')
      const [u,v]=ring.vertices[(i+1)%ring.vertices.length]
      const pad=k===0?0n:abs(exact(x)-exact(u))+abs(exact(y)-exact(v))
      for (const t of [x,u]) {
        if (2n*abs(exact(t)-mid)+pad>=exact(width)) throw Error('cannot certify group separation')
      }
    }
  }
  return groups.map((g,i)=>{
    if (f.family==='third' && i===1) {
      if (g.length!==1) throw Error('lost island')
      return null
    }
    if (g.length!==2) throw Error('lost pair')
    const witness=separator(g)
    if (!witness) throw Error('cannot certify gap')
    return witness
  })
}

if (process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.equal(process.argv.length,3,'Supply a new report filename')
  const sdk=resolve('packages/kjdraw-sdk/src')
  const bridge=resolve(sdk,'geometry/contour-wasm.js')
  const wasm=resolve(sdk,'assets/kjcontour.wasm')
  const wasmSha256=hash(readFileSync(wasm)),adapterSha256=hash(readFileSync(bridge))
  const {runContourWasm}=await import(pathToFileURL(bridge).href)
  const cases=[...multiCases()]
  assert.equal(new Set(cases.map(f=>f.id)).size,2304)
  const fixturesSha256=hash(cases.map(f=>JSON.stringify(f.request)+'\n').join(''))
  assert.equal(fixturesSha256,'66027be81c461d8f473cd989ecfbc4a73ec1133baacca0c0dfee8f096ad2fc99')
  const summary={}, rows=[]
  for (const f of cases) {
    const stats=summary[f.family]??={checked:0,refused:0,unproven:0,engine_error:0}
    const row={...f}
    try { row.engine=await runContourWasm(f.request) }
    catch(e) {
      row.status=e.details?.status==='refused'||e.message.startsWith('Contour operation refused:')?'refused':'engine_error'
      row.reason=e.message
    }
    if (!row.status) {
      try {
        row.witnesses=prove(f,row.engine.contours)
        row.status='checked'
      } catch(e) {row.status='unproven';row.reason=e.message}
    }
    stats[row.status]++
    rows.push(row)
  }
  assert.equal(wasmSha256,hash(readFileSync(wasm)))
  assert.equal(adapterSha256,hash(readFileSync(bridge)))
  writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.geometry.writeback-multi.v1',
    wasmSha256,adapterSha256,fixturesSha256,node:process.version,summary,rows})+'\n',{flag:'wx'})
  console.log({wasmSha256,fixturesSha256,summary})
  console.log([...new Set(rows.filter(r=>r.reason).map(r=>r.reason))])
  process.exitCode=Number(rows.some(r=>r.status!=='checked'))
}
