import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {collectExceptions,portable,suite,validateBench} from './suite.mjs'
import {renderReport} from './suite-report.mjs'
import {cases} from './cases.mjs'
import {diskCases,offsetCases} from './stress.mjs'

const fixturesHash = fixtures => createHash('sha256')
  .update(fixtures.map(f=>JSON.stringify(f.request)+'\n').join('')).digest('hex')
const idOf = f => ({id:f.request.id})
const wasmSha256 = '1'.repeat(64)
const meta = {wasmSha256}
const browser = {track:'D',wasmSha256,trials:[{
  cold:{totalMs:5},warm:[{name:'lens'}],highWaterLinearBytes:65536,
}]}
const e = {track:'E',wasmSha256,trials:[{center:[0,0,0],rigid:[{}],dxf2018:[{}]}]}

test('evidence must bind the same WASM and all expected synthetic inputs',()=>{
  const fixtures = [...cases()]
  const bench = {wasmSha256,fixturesSha256:fixturesHash(fixtures),reports:[{
    engine:'kjdraw',rows:fixtures.map(idOf),
  }]}
  const inputs = [...diskCases(),...offsetCases()]
  const stress = {fixturesSha256:fixturesHash(inputs),fixtures:inputs,
    reports:[{name:'current',wasmSha256,rows:inputs.map(idOf)}]}
  validateBench(bench,stress,browser,e,meta,fixtures)
  assert.throws(()=>validateBench(bench,stress,{...browser,wasmSha256:'0'.repeat(64)},e,meta,fixtures),/Mixed WASM/)
  assert.throws(()=>validateBench(bench,{...stress,fixtures:[]},browser,e,meta,fixtures),/Different stress/)
  stress.reports[0].rows.pop()
  assert.throws(()=>validateBench(bench,stress,browser,e,meta,fixtures))
})

test('exception records retain runnable inputs and distinguish diagnostics from errors',()=>{
  const f = {request:{id:'test',operation:'offset',distance:1},expected:{area:8},truth:{area:8}}
  const bench = {reports:[{engine:'kjdraw',rows:[
    {id:'test',status:'verified_checked',canonicalFailures:['pinch']},
  ]}]}
  const stress = {fixtures:[f],reports:[{name:'current',rows:[{id:'test',status:'refused'}]}],
    oracles:{geos:{mismatches:[],bufferDifferences:['test']}}}
  const identities = {seed:5,rows:[{id:'identity',status:'silent_wrong'}]}
  const rows = collectExceptions(bench,stress,[f],identities)
  assert.deepEqual(rows.map(r=>r.verdict),['canonical','refused','bufferDifferences','silent_wrong'])
  assert.deepEqual(rows[0].request,{operation:'offset',distance:1})
  assert.equal(rows[3].seed,5)
  assert.equal(rows[3].id,'identity')
})

test('paths are excluded and static HTML escapes data, including exception details',()=>{
  for (const input of ['C:/test/host','/home/example','file:///sample','error (D:\\test\\host)']) {
    assert.equal(portable('reason',input),'[detail omitted]')
  }
  const injected = '<script>alert("X")</script>'
  const report = renderReport({
    created:'test',sdk:'0',wasmSha256,files:[],exceptionRows:1,
    primary:{reports:[{engine:'kjdraw',tracks:{A:{n:1,checked:1},B:{n:1,checked:1}}}]},
    stress:{reports:[{name:'current',summary:{}}],oracles:{}},browser,endurance:e,
    identities:{seed:1,summary:{cases:1,refused:1,operations:3,checked:0,errors:0,failed:0}},
  },[{id:injected,engine:'kjdraw',source:'stress',verdict:'refused'}])
  assert.doesNotMatch(report,/<script|https?:\/\//i)
  assert.match(report,/&lt;script&gt;/)
  assert.match(report,/1 refused/)
  assert.match(report,/Review required/)
  for (const id of ['A','B','C','D','E','stress','review']) assert.match(report,new RegExp('id="'+id+'"'))
})

test('the suite protects existing evidence without requiring an empty parent',async()=>{
  const dir = await mkdtemp(join(tmpdir(),'kjdraw-suite-collision-'))
  try {
    const file = join(dir,'index.json')
    await writeFile(file,'old run')
    await assert.rejects(suite(dir),/Existing report files/)
    assert.equal(await readFile(file,'utf8'),'old run')
  } finally {
    await rm(dir,{recursive:true,force:true})
  }
})
