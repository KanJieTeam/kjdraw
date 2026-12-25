// Recheck the same binary64 Boolean question before and after interchange.
// Equality of the directed cycles is distinct from equality to the ideal set.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readFileSync,writeFileSync} from 'node:fs'
import {majorCases} from './major-arcs.mjs'
import {arrangementCases} from './arrangement-cases.mjs'
import {certifyPlanarBoolean,computePlanarContours,comparePlanarContourReadback,
  createKJDrawSDK,exportCheckedPlanarContours} from '../../../packages/kjdraw-sdk/src/index.js'

const sdk=createKJDrawSDK()
const wasm=new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url)
const digest=()=>createHash('sha256').update(readFileSync(wasm)).digest('hex')
const wasmSha256=digest(), rows=[]
const summary={verified_exact:0,unverified:0,empty:0,refused:0,formats:{JSON:0,KJD:0,DXF:0}}
const ring=v=>({closed:true,vertices:v.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
const files=[]
const major=process.argv[3]==='--major'
const fixtures=major ? majorCases().map(f=>({...f,family:'major'})) : arrangementCases()
for(const {request:{id,operation,contours,tolerance},family} of fixtures){
  const request={operation,tolerance,contours:contours.map(ring)}
  let out
  try { out=await computePlanarContours(request) }
  catch(e){
    if(e.details?.status!=='refused' && !e.message.startsWith('Contour operation refused:'))throw e
    summary.refused++
    rows.push({id,reason:e.message})
    continue
  }
  const proof=certifyPlanarBoolean(request,out.contours)
  summary[proof.status]++
  if(!out.contours.length)summary.empty++
  const check=(decoded,format)=>{
    assert.equal(comparePlanarContourReadback(out.contours,decoded).status,'verified_checked',id)
    const after=certifyPlanarBoolean(request,decoded)
    assert.equal(after.status,proof.status,id+' '+format)
    assert.equal(after.reason,proof.reason,id+' '+format)
    assert.deepEqual(after.differenceBand,proof.differenceBand,id+' '+format)
    assert.deepEqual(after.differenceArea,proof.differenceArea,id+' '+format)
    summary.formats[format]++
  }
  check(JSON.parse(JSON.stringify(out.contours)),'JSON')
  const expected=out.contours.map(r=>({hole:r.hole,v:r.vertices.map(({point:[x,y],bulge})=>[x,y,bulge])}))
  const record={id,exact:proof.status==='verified_exact',count:expected.length}
  for(const format of ['KJD','DXF']){
    const {data,readback}=await exportCheckedPlanarContours(request,format,'millimeter')
    assert.equal(readback.status,'verified_checked',id)
    const doc=await sdk.readDocument(data,{format})
    assert.equal(doc.header.units,'millimeter',id)
    check(doc.listEntities().map(({payload})=>({closed:payload.closed,vertices:payload.vertices})),format)
    if(format==='DXF') files.push({family,expected,dxf:data})
  }
  rows.push(record)
}
assert.equal(rows.length,major ? 88 : 1968)
console.log(summary)
const child=spawnSync(process.env.KJDRAW_PYTHON || 'python',
  [fileURLToPath(new URL('./dxf-cycles.py',import.meta.url))],
  {input:JSON.stringify(files),encoding:'utf8',windowsHide:true,timeout:180000})
if(child.error) throw child.error
assert.equal(child.status,0,child.stderr)
const independent=JSON.parse(child.stdout)
assert.equal(independent.checked,summary.formats.DXF)
assert.equal(digest(),wasmSha256)
console.log({ezdxf:independent.ezdxf,checked:independent.checked,rings:independent.rings,arcs:independent.arcs})
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({
  schema:'kjdraw.arrangement-readback.v1',wasmSha256,major,summary,independent,rows,
})+'\n',{flag:'wx'})
assert.equal(summary.refused,0)
if(major)assert.equal(summary.verified_exact,88)
