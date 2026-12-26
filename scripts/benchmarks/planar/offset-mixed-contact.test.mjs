import test from 'node:test'
import {computePlanarContourSequence} from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import {mixedCases,checkMixed} from './offset-mixed-contact.mjs'

for (const island of [false,true]) for (const dd of [-.5,.5]) {
  test(`tangent annulus with ${island?'island':'separate square'} and follow-up offset ${dd}`,async () => {
    for (const row of mixedCases()) {
      if (row.island!==island || row.dd!==dd) continue
      const {geometry} = await computePlanarContourSequence(row.input)
      checkMixed(row,geometry)
    }
  })
}
