import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, computePlanarContours, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { linearFrameTrials } from '../packages/kjdraw-sdk/src/geometry/rounding.js'

const rectangle = [[0,0],[4,0],[4,2],[0,2]]
const ring = points => ({closed:true,vertices:points.map(([x,y]) => ({point:[x,y,0],bulge:0}))})
const request = (rows,operation='difference') => ({operation,tolerance:1e-7,contours:rows.map(ring)})
const hole = [[2,2],[3,1],[1,1]]
const tip = ([x,y]) => x === 2 && y === 2

test('native replay requires the actual tip and an exactly collinear through edge', () => {
  const expected = [ring([...rectangle.slice(0,3),[2,2],rectangle[3]]),ring(hole)]
  const {contours} = request([rectangle,hole])
  const {restore} = linearFrameTrials(contours,expected,1e-7,false).next().value
  assert.deepEqual(restore(contours),expected)
  for (const [edge,point] of [
    [rectangle,[2,2-2**-52]], // The native tip does not witness the expected point.
    [[[0,0],[4,0],[4,2+2**-51],[0,2]],[2,2]], // Nonzero determinant.
  ]) {
    const actual = [ring(edge),ring([point,...hole.slice(1)])]
    assert.deepEqual(restore(actual),actual)
  }
})

test('a touching hole retains distinct collinear cuts across the tolerance boundary', async () => {
  for (const [x,slope] of [
    [2+2**-51,0],[2.0000001,0],[2.0000001000000003,0],[2+2**-24,0.5],[2+2**-23,0.5],
  ]) {
    const shear = points => points.map(([u,v]) => [u,v+u*slope])
    const outer = [...rectangle.slice(0,3),[x,2],rectangle[3]]
    const input = request([shear(outer),shear(hole)])
    const result = await computePlanarContourFrame(input)
    assert.equal(result.status,'verified_checked',result.reason)
    assert.equal(result.cumulativeDistanceUpper,0)
    assert.equal(result.symmetricDifferenceUpper,0)
    const [ox,oy] = result.origin
    const ticks = x => BigInt(x*2**52)
    function cycle(points) {
      const candidates = points.map((_,i) => points.slice(i).concat(points.slice(0,i)))
      return candidates.sort((a,b) => String(a).localeCompare(String(b)))[0]
    }
    for (const [isHole,points] of [[true,hole],[false,[...outer.slice(0,4),[2,2],outer[4]]]]) {
      const actual = result.localContours.find(c => c.hole === isHole)
      const world = actual.vertices.map(({point:[u,v]}) => [ticks(ox)+ticks(u),ticks(oy)+ticks(v)])
      assert.deepEqual(cycle(world),cycle(shear(points).map(p => p.map(ticks))))
    }
  }
})

test('one binary64 step separates the boundaries on both sides of the edge', async () => {
  for (const [operation,y,base] of [['union',2+2**-51,3],['difference',2-2**-52,1]]) {
    const input = request([rectangle,[[2,y],[3,base],[1,base]]],operation)
    const result = await computePlanarContourFrame(input)
    assert.equal(result.status,'verified_checked',result.reason)
    const [outer,triangle] = [...result.localContours].sort((a,b) => b.vertices.length-a.vertices.length)
    assert.equal(outer.vertices.length,4)
    assert.equal(triangle.vertices.length,3)
    assert.equal(triangle.hole,operation === 'difference')
    const [ox,oy] = result.origin
    assert.ok(triangle.vertices.some(({point:[u,v]}) => u+ox === 2 && v+oy === y))
  }
})

test('JSON refuses loss or movement of just the outer occurrence even with zero set difference', async () => {
  const input = request([rectangle,hole])
  const file = await exportPlanarContourFrame(input,'JSON','meter')
  assert.equal(file.status,'verified_checked',file.reason)
  for (const action of ['delete','slide']) {
    const doc = JSON.parse(file.data)
    const [ox,oy] = doc.origin
    const outer = doc.localContours.find(r => !r.hole)
    const i = outer.vertices.findIndex(({point:[x,y]}) => tip([x+ox,y+oy]))
    assert.ok(i >= 0)
    if (action === 'delete') outer.vertices.splice(i,1)
    else outer.vertices[i].point[0] += 2**-30
    const local = request([rectangle,hole].map(row => row.map(([x,y]) => [x-ox,y-oy])))
    assert.equal(certifyPlanarBoolean(local,doc.localContours).status,'verified_exact')
    const proof = await verifyPlanarContourFrameFile(input,JSON.stringify(doc),'JSON','meter')
    assert.deepEqual(proof,{status:'refused',reason:'frame-mismatch'})
  }
})

const tiny = Number.MIN_VALUE
const external = [[tiny,2],[1,3],[-1,3]]

test('the least positive double and the adjacent corner survive all three frame formats', async () => {
  for (const [op,tipShape] of [['union',external],['difference',[[tiny,2],[3,1],[1,1]]]]) {
    const input = request([rectangle,tipShape],op)
    for (const format of ['JSON','KJD','DXF']) {
      const file = await exportPlanarContourFrame(input,format,'meter')
      assert.equal(file.status,'verified_checked',file.reason)
      const decoded = await readPlanarContourFrame(file.data,format,'meter')
      const checked = await verifyPlanarContourFrameFile(input,file.data,format,'meter')
      assert.equal(checked.status,'verified_checked',checked.reason)
      assert.equal(checked.tolerance,1e-7)
      assert.equal(checked.cumulativeDistanceUpper,0)
      assert.equal(checked.symmetricDifferenceUpper,0)
      for (const {origin,localContours} of [decoded,checked]) {
        const [outer,triangle] = localContours.toSorted((a,b) => b.vertices.length-a.vertices.length)
        const coords = r => r.vertices.map(({point:[x,y]}) => [x+origin[0],y+origin[1]])
        assert.equal(outer.vertices.length,5)
        assert.equal(triangle.vertices.length,3)
        for (const r of [outer,triangle])
          assert.equal(coords(r).filter(([x,y]) => x === tiny && y === 2).length,1)
        const points = coords(outer)
        const i = points.findIndex(([x,y]) => x === tiny && y === 2)
        assert.deepEqual(points[(i+1)%5],[0,2])
      }
    }
  }
})

test('subnormal probe preserves the tolerance ratio and rejects a lossy inverse', async () => {
  const input = request([rectangle,external],'union')
  const output = [ring([...rectangle.slice(0,3),[tiny,2],rectangle[3]]),ring(external)]
  const scaled = tolerance => [...linearFrameTrials(input.contours,output,tolerance,false)]
    .filter(trial => trial.tolerance !== undefined)
  assert.equal(scaled(1e-2).length,0)
  const [trial] = scaled(input.tolerance)
  const scale = trial.tolerance/input.tolerance
  assert.equal(scale,64)
  const native = await computePlanarContours({...input,contours:trial.contours,tolerance:trial.tolerance})
  const original = trial.undo(native.contours)
  assert.equal(certifyPlanarBoolean(input,original).status,'verified_exact')
  const altered = structuredClone(native.contours)
  const tip = altered.flatMap(r => r.vertices).find(v => v.point[1] === tiny*scale)
  tip.point[1] += tiny
  assert.equal(trial.undo(altered),undefined)
})
