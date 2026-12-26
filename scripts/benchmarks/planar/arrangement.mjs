// Standalone adversarial corpus. Separate from historical Geometry Bench scores.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {arrangementCases,tightReplayCases} from './arrangement-cases.mjs'
import {assess,oracleIssue,rotatedRequest,restoredReference} from './arrangement-check.mjs'

const hash=data=>createHash('sha256').update(data).digest('hex')
const fileHash=file=>hash(readFileSync(file))
const lines=rows=>rows.map(r=>JSON.stringify(r)+'\n').join('')

export function references(exe,fixtures) {
  const inputs=[...new Map(fixtures.map(f=>[f.oracle.id,f])).values()]
  const invoke=requests=>{
    const p=spawnSync(exe,[],{input:lines(requests),encoding:'utf8',timeout:120000,
      maxBuffer:32*1024*1024,windowsHide:true})
    const rows=p.stdout?.trim().split(/\r?\n/)
    if(p.error || p.status!==0 || rows?.length!==requests.length) {
      // Isolate bad rows while preserving unaffected requests.
      if(requests.length>1) return requests.flatMap(request=>invoke([request]))
      return [{id:requests[0].id,ok:false,reason:'CGAL process or row count failure',
        status:p.status,signal:p.signal,code:p.error?.code}]
    }
    return rows.map((line,i)=>{
      try { return JSON.parse(line) }
      catch { return {id:requests[i].id,ok:false,reason:'CGAL returned invalid JSON',line} }
    })
  }
  const records={}
  for(let i=0;i<inputs.length;i+=24) {
    const batch=inputs.slice(i,i+24)
    const results=invoke(batch.map(f=>f.oracle))
    for(const [j,f] of batch.entries()) {
      const raw=results[j]
      const record={request:f.oracle,raw}
      records[f.oracle.id]=record
      const issue=oracleIssue(f.oracle,raw)
      if(!issue?.startsWith('repeated vertex')) continue
      // Triggered solely by the projected oracle geometry, before WASM runs.
      const request=rotatedRequest(f)
      const [answer]=invoke([request])
      const restored=restoredReference(f,raw,answer)
      record.retry={reason:issue,transform:'local (u-v, u+v), divide area by two',request,answer,restored}
    }
  }
  return records
}

async function measure(name,root,fixtures,oracles) {
  const dir=resolve(root,'packages/kjdraw-sdk/src')
  const wasm=resolve(dir,'assets/kjcontour.wasm'), adapter=resolve(dir,'geometry/contour-wasm.js')
  const wasmSha256=fileHash(wasm),adapterSha256=fileHash(adapter)
  const {runContourWasm}=await import(pathToFileURL(adapter).href)
  const summary={total:fixtures.length,verified_checked:0,refused:0,silent_wrong:0,oracle_unresolved:0,engine_error:0}
  const rows=[]
  for(const f of fixtures) {
    const {id,...payload}=f.request
    const ref=oracles[f.oracle.id]
    let engine
    try { engine=await runContourWasm(payload) }
    catch(err) {
      engine=err.message?.startsWith('Contour operation refused:') ?
        {refusal:err.message,code:err.details?.code} : {error:err.name??'WASM failure'}
    }
    const verdict=assess(f,ref.retry?.restored??ref.raw,engine)
    summary[verdict.status]++
    rows.push({id,oracleId:f.oracle.id,family:f.family,frame:f.frame,order:f.order,
      operation:payload.operation,engine,...verdict})
  }
  assert.equal(wasmSha256,fileHash(wasm),'WASM changed during run')
  assert.equal(adapterSha256,fileHash(adapter),'SDK changed during run')
  return {name,wasmSha256,adapterSha256,summary,rows}
}

async function main() {
  const {values,positionals}=parseArgs({allowPositionals:true,options:{case:{type:'string'},'tight-replay':{type:'boolean'}}})
  assert.equal(positionals.length,1,'Supply a new report filename')
  const replay=values['tight-replay']
  const selected=[...(replay?tightReplayCases():arrangementCases())].filter(f=>values.case===undefined || values.case===f.id)
  assert.ok(selected.length,'Unknown case')
  assert.ok(process.env.KJDRAW_CGAL,'Set KJDRAW_CGAL to the standalone executable')
  const exe=resolve(process.env.KJDRAW_CGAL),oracleSha256=fileHash(exe)
  const oracles=references(exe,selected)
  assert.equal(oracleSha256,fileHash(exe),'CGAL executable changed')
  if(replay) {
    for(const ref of Object.values(oracles)) {
      if(!ref.raw.ok) continue
      const lengths=ref.raw.contours.flatMap(({vertices})=>vertices.map(([x,y],i)=>{
        const [u,v]=vertices[(i+1)%vertices.length]
        return Math.hypot(u-x,v-y)
      }))
      ref.minProjectedChord=lengths.length?Math.min(...lengths):null
    }
  }
  const reports=[]
  if(process.env.KJDRAW_BASELINE) reports.push(await measure('baseline',process.env.KJDRAW_BASELINE,selected,oracles))
  const current=await measure('kjdraw',resolve(import.meta.dirname,'../../..'),selected,oracles)
  reports.push(current)
  const requests=selected.map(f=>f.request)
  const {refused,silent_wrong,engine_error,oracle_unresolved}=current.summary
  const exit=Number(refused+silent_wrong+engine_error>0) | (oracle_unresolved?2:0)
  const report={schema:'kjdraw.geometry.arrangement.v1',node:process.version,
    fixturesSha256:hash(lines(requests)),oracleSha256,only:values.case,exit,
    tightReplay:replay?{standardTolerance:1e-7,replayTolerance:1e-8,
      standardSubsetSha256:hash(lines(requests.map(r=>({...r,tolerance:1e-7}))))}:undefined,
    inputs:requests,oracles,reports}
  writeFileSync(positionals[0],JSON.stringify(report,(_k,v)=>
    typeof v==='number' && !Number.isFinite(v)?String(v):v,2)+'\n',{flag:'wx'})
  console.log({fixturesSha256:report.fixturesSha256,oracleSha256,uniqueOracleRequests:Object.keys(oracles).length,
    rotated:Object.values(oracles).filter(r=>r.retry?.restored).length})
  for(const r of reports) console.log(r.name,r.wasmSha256,r.summary)
  process.exitCode=exit
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try { await main() } catch(error) { console.error(error.message);process.exitCode=4 }
}
