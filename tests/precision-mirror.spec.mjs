import assert from 'node:assert/strict'
import test from 'node:test'
import { createKJDrawSDK, reflectionAcrossLine3, transformPoint3 } from '../packages/kjdraw-sdk/src/index.js'

const max = Number.MAX_VALUE, tiny = Number.MIN_VALUE, far = 2 ** 50

// Independent oracle. Use a fixed grid of 2^-1074, project the origin and
// two unit points onto the line, then reflect each through its projection.
// Differences of these exact images give the two columns of the matrix.
const bits = new DataView(new ArrayBuffer(8))
function units(value) {
  bits.setFloat64(0, Math.abs(value))
  const raw = bits.getBigUint64(0), exponent = raw >> 52n
  const fraction = raw & ((1n << 52n) - 1n)
  const magnitude = exponent ? ((1n << 52n) | fraction) << (exponent - 1n) : fraction
  return value < 0 ? -magnitude : magnitude
}

function verifyReflection(start, end) {
  const [x,y] = start.map(units), [u,v] = end.map(units)
  const dx = u - x, dy = v - y, length2 = dx*dx + dy*dy
  function image(px, py) {
    const along = (px - x)*dx + (py - y)*dy
    return [(2n*x - px)*length2 + 2n*along*dx, (2n*y - py)*length2 + 2n*along*dy]
  }
  const [e,f] = image(0n,0n), [i,j] = image(units(1),0n), [k,l] = image(0n,units(1))
  const expected = [i-e,j-f,k-e,l-f,e,f]
  const matrix = reflectionAcrossLine3(start,end)
  assert.deepEqual(matrix, reflectionAcrossLine3(end,start))
  matrix.forEach((value,index) => {
    // Compare distances to the adjacent binary64 on the exact value's
    // side. At a midpoint only the even significand is admissible.
    assert.ok(Number.isFinite(value))
    if (value === 0) assert.equal(value, expected[index] < 0n ? -0 : 0)
    const error = expected[index] - units(value)*length2
    if (!error) return
    bits.setFloat64(0, Math.abs(value))
    const raw = bits.getBigUint64(0)
    const towardLarger = value === 0 || (value > 0) === (error > 0n)
    bits.setBigUint64(0, raw + (towardLarger ? 1n : -1n))
    const adjacent = bits.getFloat64(0) * (Math.sign(value) || (error > 0n ? 1 : -1))
    const distance = expected[index] - units(adjacent)*length2
    assert.ok(error*error < distance*distance || (error*error === distance*distance && !(raw & 1n)),
      `column ${index} for ${start} -> ${end} rounded incorrectly`)
  })
}

test('mirror coefficients agree with exact projection across scales and axis directions', () => {
  for (const [a,b] of [
    [[0,0],[1,1]], [[0,0],[max,max]], [[-max,max],[max,-max]], [[max,0],[0,max]],
    [[1,2],[3,7]], [[-0.75,0.125],[1.5,0.25]], [[tiny,0],[3,4]],
    [[-max,2],[max,3]], [[max,1],[0,tiny]], [[0,0],[1,1+Number.EPSILON]],
    [[far,far+1],[far+1,far+2]], [[far,-far-3],[far+4,-far+5]],
    [[1e-9,0],[0,tiny]], [[0,1e-9],[-tiny,0]], [[-tiny,0],[1e-9,0]],
    [[-max,tiny],[max,tiny]], [[-tiny,max],[-tiny,-max]],
    [[0,tiny],[max,max]], [[tiny,0],[max,max]], [[-0,-0],[0,1]], [[-0,-0],[1,0]],
    // The diagonal's intercept is exactly halfway between adjacent values.
    ...[1,3].map(k => [[k*2**-53,-1],[0.5+k*2**-53,-0.5]]),
  ]) verifyReflection(a,b)
  assert.notEqual(reflectionAcrossLine3([0,0],[1,1+Number.EPSILON])[0], 0)
})

test('diagonal mirror swaps coordinates exactly, even when the direction overflows', () => {
  for (const sign of [-1,1]) {
    for (const [a,b] of [[0,1],[far,far+1],[0,max],[-max,max]]) {
      const matrix = reflectionAcrossLine3([a,sign*a],[b,sign*b])
      assert.deepEqual(matrix, [0,sign,sign,0,0,0])
      const point = [3,-5,7]
      assert.deepEqual(transformPoint3(matrix,point), [-5*sign,3*sign,7])
      assert.deepEqual(transformPoint3(matrix,transformPoint3(matrix,point)),point)
    }
  }
})

test('a short axis or an out-of-range translation cannot produce a mirror matrix', () => {
  for (const end of [[0,0],[0,1e-9],[1e-10,1e-10]]) {
    assert.throws(() => reflectionAcrossLine3([0,0],end), /zero-length/)
  }
  assert.throws(() => reflectionAcrossLine3([0,0],[Infinity,1]), /finite/)
  for (const end of [[max,0],[0,max],[0,0.75*max]]) {
    assert.throws(() => reflectionAcrossLine3([max,max],end), /binary64 range/)
  }
})

test('MIRROR preserves a tangent and its arc tip on a distant diagonal and rolls back refusals', async () => {
  const sdk = createKJDrawSDK(), doc = sdk.createDocument()
  const add = (type,payload) => sdk.executeCommand('CREATE',{type,payload},{document:doc})
  await add('CIRCLE',{center:[0,0],radius:1})
  await add('LINE',{start:[-2,1],end:[2,1]})
  await add('ARC',{center:[0,0],radius:1,startAngle:0,endAngle:Math.PI/2})
  const original = doc.listEntities(), ids = original.map(e => e.id)
  const mirror = (start,end) => sdk.executeCommand('MIRROR',{ids,start,end,eraseSource:true},{document:doc})
  const revision = doc.revision
  await assert.rejects(mirror([max,0],[max,1]), {
    name: 'KJValidationError',
    message: /binary64 range/,
    details: { status: 'refused', code: 'precision_exhausted' },
  })
  await assert.rejects(mirror([0,0],[1,2]), /change circle contact/)
  assert.equal(doc.revision,revision)
  assert.deepEqual(doc.listEntities(),original)

  const [circle,line,arc] = await mirror([far,far+1],[far+1,far+2])
  assert.deepEqual(circle.payload.center,[-1,1,0])
  assert.deepEqual(arc.payload.center,circle.payload.center)
  assert.equal(circle.payload.radius,1)
  assert.equal(arc.payload.radius,1)
  assert.deepEqual(line.payload.start,[0,-1,0])
  assert.deepEqual(line.payload.end,[0,3,0])
  assert.equal(arc.payload.clockwise,true)
  assert.equal(arc.payload.startAngleDegrees,90)
  assert.equal(arc.payload.endAngleDegrees,0)
  const reflected = doc.listEntities()
  assert.ok(await doc.undo())
  assert.deepEqual(doc.listEntities(),original)
  assert.ok(await doc.redo())
  assert.deepEqual(doc.listEntities(),reflected)
})

test('MIRROR fixes points on oblique axes and keeps unit radii through KJD and DXF', async () => {
  // With rounded coefficients, slope 3 used to displace the fixed point
  // by (-1/128, 1/64). With slope 4, a unit radius lost one binary64 step.
  for (const slope of [3, 4]) {
    const sdk = createKJDrawSDK(), document = sdk.createDocument()
    const x = 2 ** 45, y = slope * x
    await document.transact('On-axis primitives', tx => {
      tx.createEntity('LINE', { start: [x, y, 5], end: [0, 0, 5] })
      tx.createEntity('CIRCLE', { center: [x, y, 2], radius: 1 })
      tx.createEntity('ARC', { center: [x, y, 3], radius: 1, startAngle: 0, endAngle: Math.PI / 2 })
    })
    const before = document.listEntities()
    await sdk.executeCommand('MIRROR', {
      ids: before.map(e => e.id), lineStart: [0, 0], lineEnd: [1, slope], eraseSource: true,
    }, { document })
    function check(doc) {
      const payload = type => doc.listEntities({ type })[0].payload
      assert.deepEqual(payload('LINE').start, [x, y, 5])
      assert.deepEqual(payload('LINE').end, [0, 0, 5])
      assert.deepEqual(payload('CIRCLE').center, [x, y, 2])
      assert.deepEqual(payload('ARC').center, [x, y, 3])
      assert.equal(payload('CIRCLE').radius, 1)
      assert.equal(payload('ARC').radius, 1)
    }
    check(document)
    assert.ok(await document.undo())
    assert.deepEqual(document.listEntities(), before)
    assert.ok(await document.redo())
    check(document)
    for (const format of ['KJD', 'DXF']) {
      const source = await sdk.writeDocument(document, { format, ...(format === 'DXF' ? { version: '2018' } : {}) })
      check(await createKJDrawSDK().readDocument(source, { format }))
    }
  }
})

test('MIRROR refuses a collapsed LINE even alone or after a valid copy, with no history change', async () => {
  const sdk = createKJDrawSDK(), document = sdk.createDocument()
  await document.transact('Separate line and circle', tx => {
    tx.createEntity('CIRCLE', { center: [5, 7], radius: 1 }, { id: 'circle' })
    tx.createEntity('LINE', { start: [0, 0], end: [1, 0] }, { id: 'line' })
  })
  const before = document.serialize(), history = document.history
  for (const ids of [['line'], ['circle', 'line']]) {
    for (const eraseSource of [false, true]) {
      const args = { ids, start: [2 ** 53, 0], end: [2 ** 53, 1], eraseSource }
      await assert.rejects(sdk.executeCommand('MIRROR', args, { document }), error =>
        error.details?.code === 'precision_exhausted' && /collapse distinct LINE/.test(error.message))
      assert.equal(document.serialize(), before)
      assert.deepEqual(document.history, history)
    }
  }
})
