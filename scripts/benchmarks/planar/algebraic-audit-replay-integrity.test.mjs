import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createInterface} from 'node:readline'
import {Readable} from 'node:stream'
import test from 'node:test'
import {replay} from './algebraic-audit-replay.mjs'
import {checkManifest} from './algebraic-audit-manifest.mjs'

// Generate the synthetic subject once. Keep the original JSONL lines in memory.
const lines=execFileSync(process.execPath,['algebraic-audit-regression.mjs','degrees','--jsonl'],{
  cwd:new URL('.',import.meta.url),encoding:'utf8',windowsHide:true,maxBuffer:4*1024*1024,
}).replace(/\r?\n$/,'').split(/\r?\n/)
const rows=lines.slice(0,-2)
const summary=JSON.parse(lines.at(-2)),manifest=JSON.parse(lines.at(-1))
const hash=s=>createHash('sha256').update(s).digest('hex')
const digest=records=>hash(records.join('\n')+'\n')
const reject=(report,pattern,why)=>assert.rejects(replay(report,['degrees']),pattern,why)

// Give forged records a matching digest to isolate the fixture and evidence checks.
function reseal(records) {
  return [...records,JSON.stringify({...summary,sha256:digest(records)}),lines.at(-1)]
}
const replaceFirst=row=>reseal(rows.with(0,JSON.stringify(row)))
const replaceManifest=patch=>lines.with(-1,JSON.stringify({...manifest,...patch}))
const replaceFiles=files=>replaceManifest({files,versionSha256:hash(JSON.stringify(files))})

test('replay accepts all 60 degree fixtures over CRLF and returns both checked digests',async()=>{
  const sha256=digest(rows),versionSha256=hash(JSON.stringify(manifest.files))
  assert.equal(rows.length,60)
  assert.deepEqual(summary,{suite:'degrees',checked:60,refused:0,inconclusive:0,failed:0,sha256})
  assert.equal(manifest.node,process.version)
  assert.equal(manifest.versionSha256,versionSha256)
  const input=Readable.from([lines.join('\r\n')+'\r\n'])
  const stream=createInterface({input,crlfDelay:Infinity})
  assert.deepEqual(await replay(stream,['degrees']),{
    replayed:60,verified:{degrees:sha256},versionSha256,
  })
})

test('coverage counts rechecked comparisons, including equal phases and repeated endpoints',async()=>{
  const result=await replay(lines,['degrees'],{coverage:true})
  const {sections,sectionEvents,...counts}=result.coverage
  // 48 three-edge contacts, two coincident pairs, three unequal pairs,
  // five two-edge chains and two isolated underflow arcs. A degree-three
  // contact has one exact angular tip and one proxy on the same half.
  assert.deepEqual(counts,{vertices:48*4+2*2+3*3+5*3+2*2,
    halfEdges:2*(48*3+2+3*2+5*2+2),maxDegree:3,adjacent:48+5*3+5*5,
    againstCuts:48,exactTips:78,proxyTips:72,refinedTips:0,
    routes:48*2+5*2+5*3+2,steps:48*3+3*3+2*2+5*4+2,
    mobileVertices:48+5+8+2,mobileEdges:48+5+9+2})
  assert.equal(sections,60)
  assert.ok(sectionEvents>=sections)
  await assert.rejects(replay(lines.slice(0,-1),['degrees'],{coverage:true}),/truncated report/)
})

test('offline coverage combines isolated roots with the radius-three contact cases',()=>{
  const names=['isolation','degreeCuts']
  const run=(args,input)=>execFileSync(process.execPath,args,{
    cwd:new URL('.',import.meta.url),encoding:'utf8',windowsHide:true,input,maxBuffer:4*1024*1024,
  })
  const input=run(['algebraic-audit-regression.mjs',...names,'--jsonl'])
  const result=JSON.parse(run(['algebraic-audit-replay.mjs','--coverage',...names],input))
  assert.equal(result.replayed,26)
  assert.deepEqual(Object.keys(result.verified),names)
  const {sections,sectionEvents,refinedTips,...counts}=result.coverage
  assert.deepEqual(counts,{vertices:18*4+50,halfEdges:18*4+80,maxDegree:4,
    adjacent:8,againstCuts:18+8,exactTips:18+12,proxyTips:18+4,
    routes:36+28,steps:36+48,mobileVertices:18+4,mobileEdges:18+4})
  // Precision selection can change without changing topology.
  assert.equal(refinedTips,input.split('"orderDisk":').length-1)
  assert.ok(sections>=26 && sectionEvents>=sections)
})

// Each edit disappears on a JSON round trip, leaving both original digests valid.
async function noncanonical(index,token,replacement) {
  const original=lines.at(index),changed=original.replace(token,replacement)
  assert.ok(changed!==original,token)
  assert.equal(JSON.stringify(JSON.parse(changed)),original)
  await reject(lines.with(index,changed),/noncanonical JSONL/,replacement)
}

test('replay rejects duplicate keys including escaped aliases inside evidence and metadata',async()=>{
  await noncanonical(0,'"id":','"id":"other","id":')
  await noncanonical(0,'"contacts":','"\\u0063ontacts":-1,"contacts":')
  await noncanonical(-2,'"refused":','"refused":1,"refused":')
  await noncanonical(-1,'"files":','"\\u0066iles":{},"files":')
})

test('replay rejects noncanonical string escapes, number spellings and whitespace',async()=>{
  await noncanonical(0,'"degrees"','"\\u0064egrees"')
  await noncanonical(-2,'"checked":60','"checked":6e1')
  await noncanonical(-1,'{','{ ')
})

test('replay binds each record to the requested suite, fixture order and unique id',async()=>{
  await assert.rejects(replay(lines,[]),/invalid suite list/)
  await assert.rejects(replay(lines,['toString']),/unknown suite/)
  const first=JSON.parse(rows[0])
  await reject(reseal(rows.with(0,JSON.stringify({...first,suite:'angles'}))),/suite order/)
  await reject(reseal([rows[1],rows[0],...rows.slice(2)]),/fixture mismatch/,'swapped')
  await reject(reseal(rows.with(1,rows[0])),/duplicate id/)
  await reject(reseal(rows.slice(1)),/fixture mismatch/,'missing first fixture')
  await reject(reseal([...rows,rows[0]]),/suite summary mismatch/,'extra fixture')
})

test('replay rejects refusal placeholders and extra fields on otherwise valid records',async()=>{
  const first=JSON.parse(rows[0]),{suite,id}=first
  await reject(replaceFirst({suite,id,status:'refused'}),/fixture mismatch/)
  await reject(replaceFirst({...first,status:'refused'}),/invalid report record/)
  await reject(replaceFirst({...first,unexpected:true}),/invalid report record/)
})

test('a fresh suite digest cannot legitimize changed input, graph or evidence',async()=>{
  for (const [change,pattern] of [
    [row=>row.raw.reverse(),/fixture mismatch/],
    [row=>row.graph.points.pop(),/analytic counts/],
    [row=>row.evidence.contacts++,/evidence mismatch/],
  ]) {
    const row=JSON.parse(rows[0])
    change(row)
    await reject(replaceFirst(row),pattern)
  }
})

test('replay enforces the final newline in the digest, exact count and zero error counters',async()=>{
  for (const patch of [
    {sha256:hash(rows.join('\n'))},{checked:59},{checked:61},
    {refused:1},{inconclusive:1},{failed:1},
  ]) {
    const stats=JSON.stringify({...summary,...patch})
    await reject(lines.with(-2,stats),/suite summary mismatch/,JSON.stringify(patch))
  }
})

test('replay requires a complete summary and manifest followed by EOF',async()=>{
  await reject(lines.slice(0,-2),/truncated report/,'missing summary')
  await reject(lines.slice(0,-1),/truncated report/,'missing manifest')
  await reject([...lines,lines[0]],/extra report records/,'record after manifest')
  await reject([...lines,lines.at(-1)],/extra report records/,'duplicate manifest')
})

test('replay checks manifest metadata and the inventory digest',async()=>{
  await reject(lines.with(-1,'null'),/invalid manifest/)
  await reject(replaceManifest({node:null}),/invalid manifest/)
  await reject(replaceManifest({node:''}),/invalid manifest/)
  await reject(replaceManifest({versionSha256:summary.sha256}),/invalid manifest/)
})

test('a recomputed manifest digest cannot hide missing, extra or malformed inventory entries',async()=>{
  const {files}=manifest
  const subject='../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm'
  for (const path of ['./algebraic-audit-suites.mjs',subject]) {
    assert.ok(Object.hasOwn(files,path))
    const missing={...files}
    delete missing[path]
    await reject(replaceFiles(missing),/invalid manifest/,'missing '+path)
  }
  await reject(replaceFiles({...files,'./unexpected.mjs':hash('extra')}),/invalid manifest/)
  await reject(replaceFiles({...files,[subject]:'z'.repeat(64)}),/invalid manifest/)
  await reject(replaceFiles({...files,'./algebraic-network-audit.mjs':'abcd'}),/invalid manifest/)
})

test('well-formed but incorrect local hashes fail the offline byte comparison',async()=>{
  for (const path of ['./algebraic-network-audit.mjs','./algebraic-audit-suites.mjs','./algebraic-audit-degrees.mjs']) {
    const changed=replaceFiles({...manifest.files,[path]:hash('changed')})
    await reject(changed,{message:'offline verifier or fixture changed: '+path})
  }
})

// Ask Node's ESM parser for the static closure, without executing any
// verifier in the child. A file listed only as a subject is not checked
// locally, so merely seeing its name in the inventory is insufficient.
test('the offline manifest enforces every static replay dependency',()=>{
  const deps=execFileSync(process.execPath,['--experimental-vm-modules','--no-warnings',
    '--input-type=module','-e',`
      import {readFileSync} from 'node:fs'
      import {SourceTextModule} from 'node:vm'
      import {isBuiltin} from 'node:module'
      const files=new Set()
      function visit(path) {
        if (isBuiltin(path) || files.has(path)) return
        if (!path.startsWith('./') || path.slice(2).includes('/')) throw Error(path)
        files.add(path)
        const mod=new SourceTextModule(readFileSync(path,'utf8'))
        const deps=mod.moduleRequests?.map(req=>req.specifier) ?? mod.dependencySpecifiers
        for (const specifier of deps) visit(specifier)
      }
      visit('./algebraic-audit-replay.mjs')
      console.log(JSON.stringify([...files]))
    `],{cwd:new URL('.',import.meta.url),encoding:'utf8',windowsHide:true})
  for (const path of JSON.parse(deps)) {
    const files={...manifest.files,[path]:hash('changed')}
    assert.throws(()=>checkManifest({...manifest,files,versionSha256:hash(JSON.stringify(files))}),
      {message:'offline verifier or fixture changed: '+path})
  }
})
