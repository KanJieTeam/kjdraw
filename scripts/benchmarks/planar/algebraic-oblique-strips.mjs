// Synthetic oblique stripes. Run with node --expose-gc and a fresh output path.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { computeAlgebraicNetwork } from '../../../packages/kjdraw-sdk/src/index.js'

// The normal displacement of consecutive chords is 5. Each arc
// departs from its chord by at most 5*32768*2^-21 < 0.08.
export function stripes(n, mixed=true) {
  return Array.from({length:n},(_,i)=>{
    const x=4*i, y=0-3*i
    const k=mixed && i%5===0 ? 0 : ((i%3)-1 || 1)*2**(-20-i%3)
    const a=[x,y,0], b=[x+3*32768,y+4*32768,0]
    return i%2 ? {start:b,end:a,bulge:-k} : {start:a,end:b,bulge:k}
  })
}

// The radial direction at 135 degrees is the normal to the chord.
// The sagitta is < 0.126, while the normal spacing is 4*sqrt(2).
export function angled(n,sign=1) {
  const p=sign*3*Math.PI/4, h=2**-13
  return Array.from({length:n},(_,i)=>({
    center:[4*i,-4*i*sign,0],radius:2**24,clockwise:i%2===0,
    startAngle:p+(i%2?-h:h),endAngle:p+(i%2?h:-h),
  }))
}

export function checkStripes(input,g) {
  const n=input.length
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[2*n,n,n,1])
  assert.equal(g.faces[0].shell,null)
  assert.equal(g.faces[0].holes.length,n)
  const visited=new Uint8Array(2*n)
  for (const [i,edge] of g.edges.entries()) {
    assert.equal(edge.uses.length,1)
    assert.equal(edge.uses[0].source,i)
    assert.equal(edge.uses[0].reverse,false)
    for (const id of [edge.from,edge.to]) assert.equal(visited[id]++,0)
    if ('center' in input[i]) {
      const b=g.angleBounds[i]
      assert.deepEqual([b.source,b.start,b.end],[i,edge.from,edge.to])
    } else {
      for (const [id,point] of [[edge.from,input[i].start],[edge.to,input[i].end]]) {
        const p=g.points[id]
        assert.equal(Number(p.x),point[0])
        assert.equal(Number(p.y),point[1])
        assert.equal(p.w,'1')
        assert.equal(p.u,'0')
        assert.equal(p.v,'0')
      }
    }
    assert.equal(g.faces[0].holes[i],i)
    assert.deepEqual(g.walks[i],[2*i,2*i+1])
  }
}

async function sample(input,kind) {
  const start=performance.now()
  const graph=await computeAlgebraicNetwork(input)
  const milliseconds=performance.now()-start
  checkStripes(input,graph)
  const sha256=createHash('sha256').update(JSON.stringify(graph)).digest('hex')
  return {kind,n:input.length,milliseconds,sha256}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  assert.equal(process.argv.length,3,'Supply a fresh report filename')
  const cases=[]
  for (const [kind,n] of [['mixed',1024],['bulge',1536],['native',768],['mixed',100000],['native',16384]]) {
    global.gc?.()
    const row=await sample(kind==='native' ? angled(n) : stripes(n,kind==='mixed'),kind)
    cases.push(row)
    console.log(row)
  }
  writeFileSync(process.argv[2],JSON.stringify({node:process.version,cases},null,2)+'\n',{flag:'wx'})
}
