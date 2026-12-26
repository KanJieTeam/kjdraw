import assert from 'node:assert/strict'
import {test} from 'node:test'
import {checkRegionLoops} from './algebraic-audit-region-loops.mjs'

const edge = (from, to) => ({from, to})
const face = (shell, ...holes) => ({shell, holes})

test('empty selections have no boundary or orbit', () => {
  const g = {edges: [], walks: [], faces: [face(null)]}
  assert.deepEqual(checkRegionLoops(g, [], []), {boundary: [], orbits: 0})
  assert.throws(() => checkRegionLoops(g, [], [[]]), /loop count/)
  assert.throws(() => checkRegionLoops(g, [], null), /loop count/)
})

test('the cover uses each selected half-edge once in a closed directed chain', () => {
  const g = {
    edges: [edge(0,1), edge(2,1), edge(2,3), edge(0,3)],
    walks: [[0,3,4,7], [6,5,2,1]],
    faces: [face(null,1), face(0)],
  }
  const check = loops => checkRegionLoops(g, [1], loops)
  assert.deepEqual(check([[4,7,0,3]]), {boundary: [0,3,4,7], orbits: 1})
  assert.deepEqual(checkRegionLoops(g, [], []), {boundary: [], orbits: 0})
  assert.throws(() => check([]), /incomplete/)
  assert.throws(() => check([[0,3,4]]), /open/)
  assert.throws(() => check([[0,4,3,7]]), /disconnected/)
  assert.throws(() => check([[0,3,0,7]]), /repeated/)
  assert.throws(() => check([[6,5,2,1]]), /oriented/)
  for (const h of [1, -1, 0.5, 2**32, '0', [0], null, false, undefined])
    assert.throws(() => check([[h,3,4,7]]), /half-edge/)
  for (const loop of [null, {}, [], [0], new Uint8Array([0,3,4,7])])
    assert.throws(() => check([loop]), /invalid region loop/)
  for (const ids of [[1,1], ['1'], [-1], [2]])
    assert.throws(() => checkRegionLoops(g, ids, [[0,3,4,7]]), /face/)
})

test('a shell and hole stay separate even when a bridge joins their walks', () => {
  const edges = [edge(0,1), edge(1,0), edge(2,3), edge(3,2)]
  const annulus = {
    edges,
    walks: [[3,1], [0,2], [7,5], [4,6]],
    faces: [face(null,0), face(1,2), face(3)],
  }
  const bridge = {
    edges: [...edges, edge(0,2)],
    walks: [[3,1], [0,2,8,7,5,9], [4,6]],
    faces: [face(null,0), face(1), face(2)],
  }
  for (const g of [annulus, bridge]) {
    assert.deepEqual(checkRegionLoops(g, [1], [[5,7], [2,0]]),
      {boundary: [0,2,5,7], orbits: 2})
    assert.deepEqual(checkRegionLoops(g, [1,2], [[0,2]]), {boundary: [0,2], orbits: 1})
    assert.throws(() => checkRegionLoops(g, [1], [[0,2]]), /incomplete/)
    assert.throws(() => checkRegionLoops(g, [1], [[0,2], [2,0]]), /repeated/)
  }
})

test('a hole touching its shell at vertex 0 splits one orbit into two simple loops', () => {
  const g = {
    edges: [edge(0,1), edge(1,0), edge(0,2), edge(2,0)],
    walks: [[3,1], [0,2,7,5], [4,6]],
    faces: [face(null,0), face(1), face(2)],
  }
  assert.deepEqual(checkRegionLoops(g, [1], [[2,0], [5,7]]),
    {boundary: [0,2,5,7], orbits: 1})
  assert.throws(() => checkRegionLoops(g, [1], [[0,2,7,5]]), /non-simple/)
})

test('simple cycles covering all oriented edges cannot swap between two filled bands', () => {
  // Six arcs from vertex 0 to vertex 1 bound five strips in order.
  // Erase the dividers inside each band, keeping strip 3 empty.
  const g = {
    edges: Array.from({length: 6}, () => edge(0,1)),
    walks: [[10,1], [0,3], [2,5], [4,7], [6,9], [8,11]],
    faces: [face(null,0), face(1), face(2), face(3), face(4), face(5)],
  }
  const check = loops => checkRegionLoops(g, [1,2,4,5], loops)
  assert.deepEqual(check([[11,6], [0,5]]), {boundary: [0,5,6,11], orbits: 2})
  assert.throws(() => check([[0,11], [6,5]]), /crosses left-face orbits/)
  assert.throws(() => check([[0,3], [6,11]]), /oriented/)
})

test('a fully filled fan of 8192 triangles leaves only its rim', () => {
  const n = 8192, edges = [], walks = [], faces = [face(null,n)]
  const filled = [], rim = []
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n
    edges.push(edge(0,i+1), edge(i+1,next+1))
    walks.push([4*i, 4*i+2, 4*next+1])
    faces.push(face(i))
    filled.push(i+1)
    rim.push(4*i+2)
  }
  walks.push(rim.map(h => h ^ 1).reverse())
  assert.deepEqual(checkRegionLoops({edges, walks, faces}, filled, [rim]),
    {boundary: rim, orbits: 1})
})
