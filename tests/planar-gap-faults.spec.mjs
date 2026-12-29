import assert from 'node:assert/strict'
import {test} from 'node:test'
import {replay} from '../scripts/benchmarks/planar/algebraic-gap-faults.mjs'

test('a wrong containing face cannot mask a skipped sweep neighbor or a reversed gap side',async()=>{
  const expected={controls:48,wrongFaceAlone:288,wrongGapAlone:288,uncheckedWrong:288,skipped:240,flipped:48}
  for(const ext of ['js','ts'])assert.deepEqual(await replay(ext),expected)
})
