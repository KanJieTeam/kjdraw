import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computePlanarContours} from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import {auditRingContacts} from './offset-ring-audit.mjs'

const ring=rows=>({closed:true,vertices:rows.map(([x,y,bulge=0])=>({point:[x,y,0],bulge}))})
const box=(x,y,X,Y)=>ring([[x,y],[X,y],[X,Y],[x,Y]])
const a=box(0,0,2,2)
const input={
 zero:[ring([[0,0],[0,0],[6,0],[6,4],[0,4]])],
 zeroArc:[ring([[0,0,1],[0,0],[6,0],[6,4],[0,4]])],
 closedAgain:[ring([[0,0],[6,0],[6,4],[0,4],[0,0]])],
 overlapSelf:[ring([[0,0],[5,0],[3,0],[3,5],[0,5]])],
 adjacentArcCross:[ring([[-1,0,1],[1,0],[-1,-.5]])],
 nonAdjacentVertex:[ring([[0,0],[5,0],[5,4],[2,0],[0,4]])],
 vertexCross:[a,ring([[1,-1],[2,0],[1,1],[0,0]])],
 edgeVertexCross:[a,ring([[1,-1],[1,0],[1,1],[-1,1],[-1,-1]])],
 commonEdge:[a,box(2,0,3,2)],
 partialCommonEdge:[a,box(2,.5,3,1.5)],
 overlappingArc:[ring([[-5,0,1],[5,0,1]]),ring([[-4,3,-.5],[4,3],[0,8]])],
 oppositeCircle:[ring([[-5,0,1],[5,0,1]]),ring([[0,5,-1],[0,-5,-1]])],
 mixedCommon:[ring([[0,0],[5,0,1],[5,4],[0,4]]),ring([[5,0,1],[5,4],[2,2]])],
 nearHalfCross:[box(-3,-3,-1,3),ring([[-1,0,1+Number.EPSILON],[1,0,1+Number.EPSILON]])],
}

// Input geometry is exact under these integer similarities, including at
// the large origins. Touch permissions must not admit overlaps or crossings.
for (const [name,cs] of Object.entries(input)) {
  test(`invalid closed profile: ${name}`,async () => {
    for (const [u,v,o] of [[1,0,0],[3,4,0],[-4,3,99000000],[5,-12,99000000]]) {
      const contours = cs.map(c=>ring(c.vertices.map(({point:[x,y],bulge:b})=>
        [o+x*u-y*v,-o+x*v+y*u,b])))
      const inspect = () => auditRingContacts(contours,{allowSharedVertices:true,allowInteriorTouches:true})
      if (['zero','zeroArc','closedAgain'].includes(name)) {
        assert.throws(inspect,/zero length/)
      } else {
        const evidence = inspect()
        assert.equal(evidence.ok,false)
        assert.ok(evidence.violations.length)
      }
      for (const d of [-.125,.125]) {
        await assert.rejects(computePlanarContours({
          operation:'offset',distance:d*Math.hypot(u,v),tolerance:1e-7,contours,
        }), /Contour operation refused:/)
      }
    }
  })
}
