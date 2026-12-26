// Additional nested-offset and continuous-editing fixtures for Geometry Bench.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {measuredArea,projection} from './identities.mjs'
import {extraJoinContacts} from './offset-chain-audit.mjs'

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const tolerance = 1e-7

export function fixtures() {
  const bytes = execFileSync(process.env.KJDRAW_GEOS_PYTHON || 'python',
    ['-B',fileURLToPath(new URL('./offset-depth.py',import.meta.url))],{maxBuffer:16*1024*1024})
  const {cases,...reference} = JSON.parse(bytes)
  assert.equal(new Set(cases.map(f=>f.id)).size,856)
  assert.equal(cases.length,856)
  assert.equal(cases.reduce((n,f)=>n+f.path.length,0),1128)
  return {cases,reference,fixturesSha256:sha(bytes)}
}

export function check(f,step,out) {
  const {rings,area} = f.expected[step]
  if (f.family === 'chain') assert.deepEqual(extraJoinContacts(out.contours), [], 'extra arc or line return contact')
  assert.equal(out.contours.length,rings.length,'ring count')
  // GEOS approximates circular parts with chords. Its comparison threshold
  // is explicit and separate from the unchanged WASM request tolerance.
  const limit = f.family==='disk'?tolerance:2e-6
  const available = new Set(rings)
  let integrated = 0, peakBox = 0, peakAreaPerLength = 0
  for (const {vertices,closed,hole,area:reported} of out.contours) {
    assert.ok(closed && vertices.length>=2,'invalid open or short output')
    if (f.family==='disk') assert.ok(vertices.every(v=>v.bulge),'lost native arc')
    const actual = measuredArea(vertices)
    assert.ok(Number.isFinite(actual) && actual!==0 && (actual<0)===hole,'signed ring')
    const span = (x,y)=>projection(vertices,f.origin,x,y)
    const bounds = [-span(-1,0),-span(0,-1),span(1,0),span(0,1)]
    let match, best = Infinity
    for (const candidate of available) {
      const [expected,,...box] = candidate
      if ((expected<0)!==hole) continue
      const delta = Math.max(...box.map((v,i)=>Math.abs(v-bounds[i])))
      if (delta<best) {match=candidate;best=delta}
    }
    assert.ok(match && best<=limit,'ring position or role')
    available.delete(match)
    peakBox = Math.max(peakBox,best)
    const [expected,perimeter] = match
    const error = Math.max(Math.abs(expected-actual),Math.abs(expected-reported))/perimeter
    assert.ok(error<=limit,'ring area')
    peakAreaPerLength = Math.max(peakAreaPerLength,error)
    integrated += actual
  }
  const totalError = Math.max(Math.abs(area-integrated),Math.abs(area-out.area))
  const budget = f.family==='disk'?1e-8:limit*rings.reduce((n,r)=>n+r[1],0)
  assert.ok(totalError<=budget,'filled area')
  return {peakBox,peakAreaPerLength,totalError}
}

export async function run(profile,compute) {
  const rows = [], summary = {}
  for (const f of profile.cases) {
    const group = summary[f.family] ??= {checked:0,refused:0,silent_wrong:0,operations:0}
    const row = {id:f.id,status:'checked',steps:[]}
    let contours = f.inputs.map(vertices=>({closed:true,
      vertices:vertices.map(([x,y,bulge])=>({point:[x,y,0],bulge}))}))
    for (const [step,distance] of f.path.entries()) {
      const request = {operation:'offset',distance,tolerance,contours}
      group.operations++
      let out
      try {out = await compute(request)}
      catch (e) {
        if (e.details?.status!=='refused' && !e.message.startsWith('Contour operation refused:')) throw e
        row.status='refused'
        row.reason=e.message
      }
      if (out) {
        try {row.steps.push(check(f,step,out))}
        catch(e) {
          if (!(e instanceof assert.AssertionError)) throw e
          row.status='silent_wrong'
          row.reason=e.message
        }
      }
      if (row.status!=='checked') {
        Object.assign(row,{step,request,expected:f.expected[step]})
        break
      }
      contours = out.contours.map(({vertices})=>({closed:true,vertices}))
    }
    group[row.status]++
    rows.push(row)
  }
  return {summary,rows}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const profile = fixtures()
  const {computePlanarContours} = await import('../../../packages/kjdraw-sdk/src/planar-contours.js')
  const wasm = new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url)
  const wasmSha256 = sha(readFileSync(wasm))
  const result = await run(profile,computePlanarContours)
  assert.equal(sha(readFileSync(wasm)),wasmSha256)
  const report = {schema:'kjdraw.offset-depth.v1',node:process.version,wasmSha256,
    fixturesSha256:profile.fixturesSha256,reference:profile.reference,tolerance,...result}
  if (process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  console.table(result.summary)
  if (result.rows.some(r=>r.status!=='checked')) process.exitCode=1
}
