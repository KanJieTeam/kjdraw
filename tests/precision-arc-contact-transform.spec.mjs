import assert from 'node:assert/strict'
import test from 'node:test'
import {createDXFFileAdapter, createKJDrawSDK, previewAlgebraicNetwork, rotation3} from '../packages/kjdraw-sdk/src/index.js'

const sdk = createKJDrawSDK(), adapter = createDXFFileAdapter()
const circle = (x,y,r) => [0,'CIRCLE',10,x,20,y,40,r]
const line = (x,y,u,v) => [0,'LINE',10,x,20,y,11,u,21,v]
const arc = (a,b) => [0,'ARC',10,0,20,0,40,2,50,a,51,b]
const drawing = (...entities) => adapter.read([0,'SECTION',2,'ENTITIES',...entities.flat(),0,'ENDSEC',0,'EOF',''].join('\n'))
const run = (document,cmd,args) => sdk.executeCommand(cmd,{ids:document.listEntities().map(e=>e.id),...args},{document})
const reopen = async doc => adapter.read(await adapter.write(doc,{version:'2018'}))
const external = [circle(0,0,1),circle(2,0,1)]
const internal = [circle(0,0,3),circle(2,0,1)]
const tangent = [circle(0,0,1),line(-2,1,2,1)]
const endpoint = [arc(30,70),line(0,1,3,1)]
const closed = [arc(30,60),arc(60,390)]

async function incidence(doc) {
  const {graph} = await previewAlgebraicNetwork(doc,{
    ids:doc.listEntities().map(e=>e.id), expectedRevision:doc.revision,
  })
  const vertices = [new Set(),new Set()]
  for (const edge of graph.edges) for (const use of edge.uses) {
    vertices[use.source].add(edge.from)
    vertices[use.source].add(edge.to)
  }
  return [...vertices[0]].filter(v=>vertices[1].has(v))
    .map(v=>graph.edges.filter(e=>e.from===v || e.to===v).length).sort()
}

test('only exact SDK quarter turns map axes to axes', () => {
  assert.deepEqual(rotation3(Math.PI/2), [0,1,-1,0,0,0])
  assert.deepEqual(rotation3(-Math.PI), [-1,0,0,-1,0,0])
  assert.notEqual(rotation3(Math.PI/2 + Number.EPSILON)[0], 0)
  assert.notEqual(rotation3(Math.PI/2 - Number.EPSILON)[0], 0)
})

test('axis rotations preserve tangent, endpoint and common seam incidence through DXF', async () => {
  // Tangencies contribute four incident edges, a single trimmed tip
  // meeting a segment contributes three, adjacent arcs two per seam.
  for (const [pair, expected] of [[external,[4]],[internal,[4]],[tangent,[4]],[endpoint,[3]],[closed,[2,2]]]) {
    for (const angleDegrees of [90,-90,180,1170]) {
      const doc = await drawing(...pair)
      await run(doc,'ROTATE',{angleDegrees})
      assert.deepEqual(await incidence(doc),expected)
      assert.deepEqual(await incidence(await reopen(doc)),expected)
    }
  }
})

test('equivalent degree representatives do not split a closed circle after oblique rotation', async () => {
  const doc = await drawing(...closed)
  await run(doc,'ROTATE',{angleDegrees:37})
  assert.deepEqual(await incidence(await reopen(doc)),[2,2])
})

test('a rounded transform that changes a contact is refused before any selected object commits', async () => {
  for (const [pair,cmd,args] of [
    ...[external,internal,tangent,endpoint].map(pair=>[pair,'ROTATE',{angleDegrees:37}]),
    [internal,'SCALE',{factor:0.1}],
    [[arc(13,20),arc(13.000000000000002,20)],'ROTATE',{angleDegrees:37}],
    [[circle(0,0,1),circle(2+2**-51,0,1)],'MOVE',{dx:2**20}],
    [[circle(0,0,1),circle(1,0,1)],'COPY',{dx:2**54}],
  ]) {
    const doc = await drawing(...pair)
    const rev = doc.revision, before = doc.listEntities()
    await assert.rejects(run(doc,cmd,args), /change circle contact/)
    assert.equal(doc.revision,rev)
    assert.deepEqual(doc.listEntities(),before)
  }
})

test('inactive supporting roots and ordinary secants do not restrict a transform', async () => {
  for (const [pair,expected] of [
    [[arc(230,260),line(0,1,3,1)],[]],
    [[circle(0,0,1),line(2,1,4,1)],[]],
    [[circle(0,0,1),circle(1,0,1)],[4,4]],
  ]) {
    const doc = await drawing(...pair)
    await run(doc,'ROTATE',{angleDegrees:37})
    assert.deepEqual(await incidence(await reopen(doc)),expected)
  }
})
