import test from 'node:test'
import assert from 'node:assert/strict'
import {cases} from './cases.mjs'
import {coverage} from './coverage.mjs'

const examples = new Map([...cases()].map(f => [f.request.id,f]))
const ring = (vertices,hole=false) => ({vertices,hole})

test('one repeated island cannot stand in for a missing island of equal area', () => {
  const f = examples.get('square-99000000-2-union')
  const [a,b] = f.request.contours.map(v => ring(v))
  assert.deepEqual(coverage(f,[b,a]),[])
  assert.deepEqual(coverage(f,[a,a]),['missing target boundary'])
  assert.deepEqual(coverage(f,[ring([...a.vertices,...a.vertices]),b]),['repeated boundary vertex'])
})

test('nested subtraction requires the hole in the right location and role', () => {
  const f = examples.get('nested-0-0-difference')
  const [outer,inner] = f.request.contours
  const a = ring(outer), b = ring(inner,true)
  assert.deepEqual(coverage(f,[b,a]),[])
  assert.deepEqual(coverage(f,[a]),['target ring count'])
  assert.deepEqual(coverage(f,[ring(outer,true),ring(inner)]),['missing target boundary'])
  assert.deepEqual(coverage(f,[a,ring(inner.map(([x,y,k])=>[x+1,y,k]),true)]),['missing target boundary'])
})

test('bulge projections distinguish minor and major arcs and both directions', () => {
  const f = examples.get('disk-99000000-5-union')
  const [[left,y],[right]] = f.request.contours[0]
  const r = (right-left)/2, cx = left+r
  const minor = Math.tan(Math.PI/8), major = Math.tan(3*Math.PI/8)
  assert.deepEqual(coverage(f,[ring([[right,y,minor],[cx,y+r,major]])]),[])
  assert.deepEqual(coverage(f,[ring([[right,y,-major],[cx,y+r,-minor]])]),[])
  assert.deepEqual(coverage(f,[ring([[right,y,minor],[cx,y+r,-minor]])]),['missing target boundary'])
})

test('only the exact tangent may be repeated in a joined walk', () => {
  const f = examples.get('disk-0-1-union')
  const [a,b] = f.request.contours
  assert.deepEqual(coverage(f,[ring(a),ring(b)]),[])
  assert.deepEqual(coverage(f,[ring([...a,...b.slice(1),b[0]])]),[])
  assert.deepEqual(coverage(f,[ring([...a,...b.slice(1),a[0]])]),['repeated boundary vertex'])
})

test('rounded square offset needs the arc between its tangent endpoints', () => {
  const f = examples.get('square-99000000-2-offset-0.5')
  const d = f.request.distance, [x,y] = f.request.contours[0][0], k = Math.tan(Math.PI/8)
  const points = [[x,y-d,0],[x+4,y-d,k],[x+4+d,y,0],[x+4+d,y+4,k],
    [x+4,y+4+d,0],[x,y+4+d,k],[x-d,y+4,0],[x-d,y,k]]
  assert.deepEqual(coverage(f,[ring(points)]),[])
  points[1][2] = 0
  assert.deepEqual(coverage(f,[ring(points)]),['missing target boundary'])
})

test('a collapsed offset has no residual boundary', () => {
  const f = examples.get('disk-0-2-offset--2')
  assert.deepEqual(coverage(f,[]),[])
  assert.deepEqual(coverage(f,[ring(f.request.contours[0])]),['target ring count'])
})
