// Synthetic only. Run with a fresh JSON path to measure in-memory
// construction. Verification and serialization are outside the timer.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { computeAlgebraicNetwork } from '../../../packages/kjdraw-sdk/src/index.js'
import { checkStripes } from './algebraic-oblique-strips.mjs'

// Chord 2X and |bulge| = 1/2 give radius 5X/4 and sagitta X/2.
// At |x| <= 1000 the drop from the crown is less than two units,
// so a short tangent-direction wire clears the next row (pitch 4).
export function crowns(n,kind) {
  const X=2**18
  return Array.from({length:n},(_,i)=>{
    const y=4*i, reverse=i%2===1
    if (kind==='native') return {
      center:[0,y,0],radius:X,clockwise:reverse,
      startAngle:reverse ? 2.4 : 0.75,endAngle:reverse ? 0.75 : 2.4,
    }
    const point=(x,z)=>kind==='vertical' ? [z,-x,0] :
      kind==='oblique' ? [3*x-4*z,4*x+3*z,0] : [x,z,0]
    const line=kind==='mixed' && i%12===0
    const a=line ? point(-1000,y+X/2) : point(-X,y)
    const b=line ? point(1000,y+X/2) : point(X,y)
    const bulge=line ? 0 : -0.5
    return reverse ? {start:b,end:a,bulge:-bulge} : {start:a,end:b,bulge}
  })
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  assert.equal(process.argv.length,3,'Supply a fresh report filename')
  const cases=[]
  for (const [kind,n] of [['mixed',1280],['oblique',1280],['native',1280],
    ['mixed',100000],['native',16384]]) {
    const raw=crowns(n,kind)
    global.gc?.()
    const start=performance.now()
    const graph=await computeAlgebraicNetwork(raw)
    const milliseconds=performance.now()-start
    checkStripes(raw,graph)
    const sha256=createHash('sha256').update(JSON.stringify(graph)).digest('hex')
    cases.push({kind,n,milliseconds,sha256})
    console.log(cases.at(-1))
  }
  writeFileSync(process.argv[2],JSON.stringify({node:process.version,cases},null,2)+'\n',{flag:'wx'})
}
