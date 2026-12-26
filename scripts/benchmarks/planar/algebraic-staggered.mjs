// Original open curves. Use a new JSON path for each run.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {checkStripes} from './algebraic-oblique-strips.mjs'

// All long arcs are vertical translates. On |x| <= 960 each is
// less than one unit below its crown (radius >= 2^19). Short wires
// replace every eighth crown at alternating, disjoint x intervals.
export function staggered(n,kind) {
  const X=2**19, input=[], lines=[]
  const point=(x,y)=>kind==='vertical' ? [y,-x,0] :
    kind==='oblique' ? [3*x-4*y,4*x+3*y,0] : [x,y,0]
  for (let i=0;i<n;i++) {
    const native=kind==='native', y=4*i, backwards=!!(i%3)
    if (!(i%8)) {
      const h=y+(native ? X : X/2), x=(i%16 ? 1 : -1)*(160+(i*17)%700)
      lines.push({start:point(x-64,h),end:point(x+64,h),bulge:0})
    } else if (native) {
      input.push({center:[0,y,0],radius:X,clockwise:backwards,
        startAngle:backwards?2.4:0.75,endAngle:backwards?0.75:2.4})
    } else {
      const a=point(-X,y),b=point(X,y)
      input.push(backwards?{start:b,end:a,bulge:.5}:{start:a,end:b,bulge:-.5})
    }
  }
  return input.concat(lines)
}

// Rotate and translate whole families. Each short line can meet its
// assigned crown zero, one or two times. A coincident subsegment, a
// cut outside that subsegment and a short separator compete for order.
export function contactBundle(seed) {
  let state=seed+48237
  const pick=n=>((state=(Math.imul(1664525,state)+1013904223)>>>0)>>>8)%n
  const [a,b]=[[1,0],[0,-1],[3,4],[-5,6]][seed%4]
  const shift=seed%3===0?88776655:0
  const point=(x,y)=>[shift+a*x-b*y,b*x+a*y-shift,0]
  const input=[]
  function add(x,y,u,v,k=0) {
    const p=point(x,y),q=point(u,v)
    input.push(pick(2)?{start:p,end:q,bulge:k}:{start:q,end:p,bulge:-k})
  }
  for (let i=0;i<48;i++) {
    const y=8*i,h=y+2048
    add(-4096,y,4096,y,-.5)
    const x=pick(24)
    switch (pick(7)) {
      case 0: add(-16-x,h,8+x,h); break
      case 1: add(0,h,x+8,h); add(2,h,6,h); break
      case 2: add(-8-x,h-1,-4,h); add(4,h,8+x,h-1); break
      case 3: add(-64,h-1/8,64,h-1/8); add(-16,h-1/16,16,h-1/16); break
      case 4: add(-32,h+1,16,h-1); add(-28,h,20,h); break
      case 5: add(8,h,28+x,h,.125); break
    }
  }
  add(100,900,110,901)
  add(-120,901,-110,900)
  for (let i=input.length-1;i>0;i--) {
    const j=pick(i+1)
    ;[input[i],input[j]]=[input[j],input[i]]
  }
  return input
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  assert.ok(process.argv.length===3 || (process.argv.length===4 && process.argv[3]==='--small'),
    'Supply a fresh report path and optionally --small')
  const cases=[]
  for (const [kind,n,trials] of [['horizontal',1280,3],['oblique',1280,3],
    ['native',1280,3],['horizontal',100000,1],['native',16384,1]]) {
    if (process.argv[3]==='--small' && n>1280) continue
    const raw=staggered(n,kind),times=[]
    let sha256
    for (let trial=0;trial<trials;trial++) {
      global.gc?.()
      const t=performance.now()
      const g=await computeAlgebraicNetwork(raw)
      times.push(performance.now()-t)
      checkStripes(raw,g)
      const digest=createHash('sha256').update(JSON.stringify(g)).digest('hex')
      if (trial) assert.equal(digest,sha256)
      sha256=digest
    }
    cases.push({kind,n,times,sha256})
    console.log(cases.at(-1))
  }
  writeFileSync(process.argv[2],JSON.stringify({node:process.version,cases},null,2)+'\n',{flag:'wx'})
}
