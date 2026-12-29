import test from 'node:test'
import {replay} from '../scripts/benchmarks/planar/algebraic-cut-witness.mjs'

for (const mode of ['all-pairs','indexed-pairs','atom-sweep']) {
  test(mode+' requires an independent reason to split coincident intervals',async()=>{
    await replay('js',mode)
  })
}
