import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

// On a radius-five ARC from 30 to 60 degrees, x=4 cuts at (4,3)
// and y=4 cuts at (3,4). These cuts and (4,4) bound a single face.
// Bounding either radical with sqrt(2) instead of sqrt(3) loses a cut.
const rotate=(q,x,y)=>[[x,y],[0-y,x],[0-x,0-y],[y,0-x]][q]
for(const q of [0,1,2,3]) for(const clockwise of [false,true]){
  test('exact degree endpoints retain both secants in quadrant '+q+' clockwise='+clockwise,async()=>{
    const startAngleDegrees=q*90+(clockwise?60:30)
    const endAngleDegrees=q*90+(clockwise?30:60)
    const arc={center:[0,0,0],radius:5,clockwise,startAngleDegrees,endAngleDegrees,
      startAngle:startAngleDegrees*Math.PI/180,endAngle:endAngleDegrees*Math.PI/180}
    const line=(x,y,u,v)=>({start:[...rotate(q,x,y),0],end:[...rotate(q,u,v),0],bulge:0})
    const input=[arc,line(4,0,4,5),line(0,4,5,4)]
    const g=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(input)))
    assert.deepEqual(g.sources,input)
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[9,9,2,2])
    const [b]=g.angleBounds
    assert.ok(b.startExact && b.endExact)
    assert.deepEqual([g.points[b.start].r,g.points[b.end].r],['3','3'])

    // Compare the exact coordinates of every shared vertex, including
    // integer roots returned in an unreduced radical representation.
    function at(x,y){
      const [X,Y]=rotate(q,x,y)
      const matches=g.points.flatMap((p,i)=>{
        const equal=(a,u,n)=>{
          const d=(BigInt(n)*BigInt(p.w)<<BigInt(-g.exponent))-BigInt(a)
          const c=BigInt(u)
          return d*c>=0n && d*d===c*c*BigInt(p.r)
        }
        return equal(p.x,p.u,X) && equal(p.y,p.v,Y)?[i]:[]
      })
      assert.equal(matches.length,1)
      return matches[0]
    }
    const a=at(4,3),c=at(3,4),d=at(4,4)
    const shell=g.walks[g.faces[1].shell]
    assert.equal(shell.length,3)
    const next=new Map([[a,d],[d,c],[c,a]])
    const sources=new Map([[a,1],[d,2],[c,0]])
    for(const dart of shell){
      const edge=g.edges[dart>>1]
      const from=dart%2?edge.to:edge.from,to=dart%2?edge.from:edge.to
      assert.equal(next.get(from),to)
      assert.equal(edge.uses.length,1)
      assert.equal(edge.uses[0].source,sources.get(from))
      next.delete(from)
    }
    assert.equal(next.size,0)
  })
}
