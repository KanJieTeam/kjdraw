// Independent check of strictly positive world-coordinate strips. Use
// the JSON produced by offset-directions.mjs from the same WASM build.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { runContourWasm } from '../../../packages/kjdraw-sdk/src/geometry/contour-wasm.js'

const wasm = new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url)
const hash = () => createHash('sha256').update(readFileSync(wasm)).digest('hex')
const {schema,wasmSha256,rows} = JSON.parse(readFileSync(process.argv[2],'utf8'))
assert.equal(schema,'kjdraw.offset-directions.v1')
assert.equal(hash(),wasmSha256)
const cases=[]
for (const {group,request,status} of rows) {
  if (group!=='below' || request.contours[0].vertices[0].point[0] < 1e7) continue
  // Two nested boxes under dilation have no approaching gap.
  if (request.contours.length===2 && request.distance>0) continue
  assert.equal(status,'checked')
  const contours=request.contours.map(c=>c.vertices.map(({point:[x,y]})=>[x,y,0]))
  const answer=await runContourWasm({...request,contours})
  assert.ok(Number.isFinite(answer.validation?.maxTranslationError))
  cases.push([request,answer])
}
assert.equal(cases.length,216)
assert.equal(hash(),wasmSha256)
const result=JSON.parse(execFileSync(process.env.KJDRAW_PYTHON || 'python',
  ['-B',fileURLToPath(new URL('./offset-grid.py',import.meta.url))],
  {input:JSON.stringify(cases),encoding:'utf8'}))
assert.equal(result.checked,216)
assert.equal(result.strictPairs,552)
console.log({wasmSha256,...result})
