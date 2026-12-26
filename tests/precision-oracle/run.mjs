import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import * as sdk from '../../packages/kjdraw-sdk/src/index.js'
import { requiredWasmExports, runBrowserBatch } from './browser.mjs'

const { values } = parseArgs({
  options: {
    native: { type: 'boolean' }, browser: { type: 'boolean' },
    'point-circles': { type: 'boolean' },
    json: { type: 'boolean' }, wasm: { type: 'string' },
  },
})
const wasmPath = values.wasm ?? fileURLToPath(new URL('../../web/public/kjcore/kjcore.wasm', import.meta.url))

const ORIENT = 'orientation2'
const LL = 'intersectLineLine2'
const LC = 'intersectLineCircle2'
const CC = 'intersectCircleCircle2'
const toleranceKeys = ['absolute', 'relative', 'angular']
const modes = ['segment', 'ray', 'line']
const tolerances = ['default', 'tight']
const scaleExponents = [
  -1074, -1022, -600, -537, -536, -500, -250, -80, -15, 0,
  30, 80, 250, 256, 500, 511, 512, 600, 900, 1020,
]

// Expand the required ID combinations independently of the Python generator.
function series(prefix, ...axes) {
  let tags = [prefix]
  for (const axis of axes) tags = tags.flatMap(tag => axis.map(value => `${tag}-${value}`))
  return tags
}

const margins = [...series('absolute', [0, 1, 2, 3]), ...series('relative', [0, 1, 2, 3])]

// Floors for the seeded corpus. The original 13 large46 IDs are split 1/1/8/3.
// Additional IDs are allowed in every group, in any order.
const minimumCoverage = {
  [ORIENT]: {
    cases: 492, rejects: { InvalidTolerance: 3 },
    tags: [
      'left', 'right', 'collinear', 'repeated', 'opposite-max', 'large46',
      ...series('cancel', [0, 1, 2], [0, 1, 2]), ...series('reverse', [0, 1, 2], [0, 1, 2]),
    ],
  },
  [LL]: {
    cases: 1872, rejects: { DegenerateDirection: 35, InvalidTolerance: 3, UnrepresentableIntersection: 72 },
    tags: [
      'cross', 'long', 'parallel', 'overlap', 'endpoint', 'gap', 'coincident', 'cancel',
      'overflow', 'tie-0', 'tie-1', 'large46', ...modes, ...series('b', modes), ...margins,
      ...series('collinear', modes, modes, [-2, 0, 0.5, 1, 2], [-1, 1]),
      ...series('remote-contact', [0, 1], [0, 1], [0, 1]),
      ...series('near-overflow', [0, 1], [0, 1], [0, 1]),
      'remote-span-0', 'remote-span-1', 'signed-zero-endpoint',
    ],
  },
  [LC]: {
    cases: 628, rejects: { DegenerateDirection: 23, InvalidRadius: 1, UnrepresentableIntersection: 16, InvalidTolerance: 3 },
    tags: [
      'diameter', 'oblique', 'long', 'reversed', 'subnormal', 'point-circle', 'overflow-direction',
      ...modes, ...margins, ...series('cancel', [-26, -500, -536, -537, -800]),
      ...series('tangent', tolerances, [0, 1, 2]),
      ...series('large46', ['1-0', '1-1', '1-2', '17-0'], tolerances),
    ],
  },
  [CC]: {
    cases: 656, rejects: { InvalidRadius: 1, UnrepresentableIntersection: 1, InvalidTolerance: 3 },
    tags: [
      'identical-points', 'nearby-points', 'signed-zero-point',
      'triangle', 'coincident', 'concentric', 'point-circle', 'contained', 'opposite-max',
      ...series('pair', [0, 1, 2, 3, 4]), ...series('swap', [0, 1, 2, 3, 4]),
      ...series('external', tolerances, [0, 1, 2]), ...series('internal', tolerances, [0, 1, 2]),
      ...series('large46', [1, 0, 32768]),
    ],
  },
}

// Pin the inputs as well as the answers. An unchanged ID with a changed
// radius or missing tight tolerance can otherwise agree on all five paths.
function validateLarge46(requireCase) {
  const n = 2 ** 28, span = 2 * n
  const origin = [0, 0]
  const tight = { tolerance: { absolute: 1e-30, relative: 1e-30, angular: 1e-30 } }
  function check(op, tag, args, expected, options = tight) {
    const row = requireCase(op, tag)
    assert.deepEqual(row.args, args, row.id + ' inputs')
    assert.deepEqual(row.options, options, row.id + ' options')
    assert.deepEqual(row.expected, expected, row.id + ' analytic result')
  }
  function hits(points, parametersA = [], parametersB = []) {
    return { kind: points.length ? 'point' : 'none', points, parametersA, parametersB }
  }
  check(ORIENT, 'large46', [origin, [n, n - 1], [n + 1, n]], 1)
  check(LL, 'large46', [[-n, 1 - n], [n, n - 1], [-n - 1, -n], [n + 1, n]],
    hits([origin], [0.5], [0.5]))
  for (const [radius, y, roots] of [[1, 0, [-1, 1]], [1, 1, [0]], [1, 2, []], [17, 0, [-17, 17]]]) {
    const expected = hits(roots.map(x => [x, y]), roots.map(x => (span + x) / (2 * span)))
    for (const mode of tolerances) {
      check(LC, `large46-${radius}-${y}-${mode}`, [[-span, y], [span, y], origin, radius],
        expected, mode === 'tight' ? tight : {})
    }
  }
  check(CC, 'large46-1', [origin, n, [span, 1], n], hits([]))
  check(CC, 'large46-0', [origin, n, [span, 0], n], hits([[n, 0]]))
  // The third chord has length 1. Its half-normal is (-2^-15, 1/2)
  // divided by sqrt(1+2^-28). At the midpoint, the x correction is
  // below 2^-43 and the y remainder after 1 - 2^-29 is below 2^-57.
  const dx = 2 ** -15, dy = 0.5 - 2 ** -30
  check(CC, 'large46-32768', [origin, n + 0.5, [span, 32768], n + 0.5],
    hits([[n - dx, 16384 + dy], [n + dx, 16384 - dy]]))
}

function validateCoverage(records) {
  assert.ok(Array.isArray(records), 'Oracle must return an array')
  const byId = new Map()
  for (const row of records) {
    const { id, op } = row
    assert.ok(typeof op === 'string' && Object.hasOwn(minimumCoverage, op), `Unknown operation: ${op}`)
    assert.ok(typeof id === 'string' && id.startsWith(`${op}/`) && id.length > op.length + 1,
      `Invalid case ID for ${op}: ${id}`)
    assert.ok(!byId.has(id), `Duplicate case ID: ${id}`)
    if (op === ORIENT && row.expected.error) {
      assert.equal(row.expected.error, 'InvalidTolerance', `Unexpected orientation rejection: ${id}`)
    }
    byId.set(id, row)
  }

  function requireCase(op, tag, error) {
    const id = `${op}/${tag}`
    const row = byId.get(id)
    assert.ok(row, `Missing oracle case: ${id}`)
    if (error) assert.deepEqual(row.expected, { error }, `Wrong rejection for ${id}`)
    return row
  }

  validateLarge46(requireCase)
  for (const [op, { cases, rejects, tags }] of Object.entries(minimumCoverage)) {
    const rows = records.filter(row => row.op === op)
    assert.ok(rows.length >= cases, `${op}: expected at least ${cases} cases, got ${rows.length}`)
    for (const [error, minimum] of Object.entries(rejects)) {
      const count = rows.filter(row => row.expected.error === error).length
      assert.ok(count >= minimum, `${op}: expected at least ${minimum} ${error} rejections, got ${count}`)
    }
    for (let i = 0; i < 48; i++) requireCase(op, `lattice-${i}`)
    for (const e of scaleExponents) requireCase(op, `scale-${e}`)
    for (const tag of [...tags, ...tolerances]) requireCase(op, tag)
  }

  // Each mixed-scale draw supplies four operations with shared geometry.
  // Detect a substituted row even if the per-operation counts are unchanged.
  for (let i = 0; i < 320; i++) {
    const [orientation, ll, lc, cc] = [ORIENT, LL, LC, CC].map(op => requireCase(op, `mixed-${i}`))
    const [a, b, c] = orientation.args
    assert.deepEqual(ll.args.slice(0, 3), [a, b, c], ll.id)
    assert.deepEqual(lc.args, [a, b, c, cc.args[1]], lc.id)
    assert.deepEqual([cc.args[0], cc.args[2]], [a, b], cc.id)
    for (const row of [ll, lc, cc]) assert.deepEqual(row.options.tolerance, orientation.options.tolerance, row.id)
  }
  for (const [tag, args, x] of [
    ['cross', [[0, 0], [10, 0], [5, -2], [5, 2]], 5],
    ['tie-0', [[0, 0], [2, 0], [1, -1], [1 + Number.EPSILON, 1]], 1],
  ]) {
    const row = requireCase(LL, tag)
    assert.deepEqual(row.args, args, row.id)
    assert.deepEqual(row.options, {}, row.id)
    assert.deepEqual(row.expected, { kind: 'point', points: [[x, 0]], parametersA: [0.5], parametersB: [0.5] }, row.id)
  }

  const defaults = { absolute: 1e-9, relative: 1e-12, angular: 1e-10 }
  const partial = { absolute: 1e-12, relative: 1e-7, angular: 1e-15 }
  for (const op of [ORIENT, LL, LC, CC]) {
    for (const key of toleranceKeys) {
      const invalid = requireCase(op, `invalid-${key}`, 'InvalidTolerance')
      assert.deepEqual(invalid.options, { tolerance: { ...defaults, [key]: 0 } }, invalid.id)
      const row = requireCase(op, `partial-${key}`)
      assert.deepEqual(row.options, { tolerance: { [key]: partial[key] } }, row.id)
      assert.ok(!row.expected.error)
    }
  }
  for (const op of [LL, LC]) requireCase(op, 'degenerate', 'DegenerateDirection')
  for (const op of [LC, CC]) {
    requireCase(op, 'invalid-radius', 'InvalidRadius')
    requireCase(op, 'collapsed', 'UnrepresentableIntersection')
  }
  requireCase(LC, 'overflow-root', 'UnrepresentableIntersection')
  // Strict equality checks the sign at each coordinate, including the positive zeros.
  assert.deepEqual(requireCase(LC, 'signed-zero').args, [[-1, -0], [1, -0], [0, 0], 1])
  assert.deepEqual(requireCase(LL, 'signed-zero-endpoint').args, [[-0, 0], [2 ** 40, 0], [0, -0], [2 ** 40, 1]])
  assert.deepEqual(requireCase(CC, 'signed-zero-point').args, [[-0, 0], 0, [0, 0], 2 ** -40])

  // ID ranges in filter_cases.py. A fast miss must not replace a validation
  // error, nor any of the known crossings or overlaps.
  const filters = records.filter(row => row.id.startsWith(`${row.op}/filter-`))
  const byNumber = new Map(filters.map(row => [row.id.split('/filter-')[1], row]))
  assert.equal(filters.length, byNumber.size, 'Repeated filter ID across operations')
  for (let i = 0; i < 396; i++) {
    const row = byNumber.get(String(i))
    assert.ok(row, `Missing filter case ${i}`)
    const { id, expected } = row
    if (i < 144) assert.equal(expected.kind, 'none', id)
    else if (i < 176 && i % 4 !== 3) assert.equal(expected.error, 'DegenerateDirection', id)
    else if (i >= 192 && i < 228) assert.ok(expected.points?.length > 0, id)
    else assert.ok(!expected.error, id)
  }

  // Analytic crossings are invariant under all mode changes here. Check
  // the independent oracle itself against the known point and parameters.
  for (const [family, ta, tb] of [
    ['shared', [1, 0], [1, 0]],
    ['junction', [0.5, 0.5], [1, 0]],
    ['proper', [0.25, 0.75], [0.5, 0.5]],
    ['asymmetric', [5/8, 3/8], [3/10, 7/10]],
  ]) {
    for (const swap of [0, 1]) for (const i of [0, 1]) for (const j of [0, 1]) {
      for (const m of modes) for (const n of modes) {
        const existing = family === 'shared' && m === 'segment' && n === 'segment'
        const tag = existing ? `remote-contact-${swap}-${i}-${j}` : `shallow-${family}-${swap}-${i}-${j}-${m}-${n}`
        const { id, expected } = requireCase(LL, tag)
        assert.deepEqual(expected, {
          kind: 'point', points: [[ta[0] * 2 ** 40, 0]],
          parametersA: [(swap ? tb : ta)[i]], parametersB: [(swap ? ta : tb)[j]],
        }, id)
      }
    }
  }

  // Clip a backwards ray before trying to round an overflowing parameter.
  for (const [scale, h] of [2 ** 40, 2 ** 1023, 2 ** 1023].entries()) {
    for (const family of ['end', 'mid']) for (const sign of [-1, 1]) for (const flip of [0, 1]) {
      const x = family === 'end' ? h : h / 2
      const edge = family === 'end' ? 1 - flip : 0.5
      for (const m of ['line', 'ray']) for (const n of modes) for (const swap of [0, 1]) {
        const tag = `extended-${scale}-${family}-${sign}-${flip}-${m}-${n}-${swap}`
        const { id, expected } = requireCase(LL, tag)
        if (m === 'ray' && sign < 0) {
          assert.deepEqual(expected, { kind: 'none', points: [], parametersA: [], parametersB: [] }, id)
        } else if (scale === 2) {
          assert.deepEqual(expected, { error: 'UnrepresentableIntersection' }, id)
        } else {
          assert.deepEqual(expected, {
            kind: 'point', points: [[x, 0]],
            parametersA: [swap ? edge : sign * x], parametersB: [swap ? sign * x : edge],
          }, id)
        }
      }
    }
  }

  for (const swap of [0, 1]) for (const i of [0, 1]) for (const j of [0, 1]) {
    const suffix = `shallow-miss-${swap}-${i}-${j}`
    assert.equal(requireCase(LL, suffix).expected.kind, 'none', suffix)
    // The short segment misses, but its forward ray reaches x = 2h/3.
    // Evaluate each reversed parameter as a fraction before rounding.
    for (const m of ['line', 'ray']) for (const n of ['line', 'ray']) {
      const { id, expected } = requireCase(LL, `${suffix}-${m}-${n}`)
      const long = [2/3, 1/3], short = [4/3, -1/3]
      const a = (swap ? short : long)[i], b = (swap ? long : short)[j]
      if ((m === 'ray' && a < 0) || (n === 'ray' && b < 0)) {
        assert.equal(expected.kind, 'none', id)
      } else {
        assert.deepEqual(expected, {
          kind: 'point', points: [[2 ** 41 / 3, 0]], parametersA: [a], parametersB: [b],
        }, id)
      }
    }
  }
  for (const k of [0, 1, 2]) {
    for (const tag of series('offset', [k], [0, 1], [0, 1], [0, 1], modes, modes)) {
      assert.equal(requireCase(LL, tag).expected.kind, k === 2 ? 'none' : 'overlap', tag)
    }
  }

  // Each dominant span is 1/2. Only the first gap fits on both axes.
  for (const [m, n] of [['segment', 'segment'], ['segment', 'ray'], ['ray', 'segment']]) {
    for (const k of [0, 1, 2, 3]) for (const swap of [0, 1]) {
      const { id, args, expected } = requireCase(LL, `diagonal-gap-${m}-${n}-${k}-${swap}`)
      assert.deepEqual(expected, {
        kind: k === 0 ? 'point' : 'none', points: k === 0 ? [args[0]] : [],
        parametersA: k === 0 ? [0] : [], parametersB: [],
      }, id)
    }
  }

  // Opposing rays have one unit of projected length on the shorter side.
  // At the exact boundary both orders must still snap to the first origin.
  for (const sign of [-1, 1]) for (const k of [0, 1, 2, 3]) {
    for (const tag of series('ray-limit', ['abs', 'rel'], ['x', 'y', 'diag'], [sign], [k], [0, 1])) {
      const { id, args, expected } = requireCase(LL, tag)
      if (k < 2) {
        assert.deepEqual(expected, { kind: 'point', points: [args[0]], parametersA: [0], parametersB: [] }, id)
      } else {
        assert.equal(expected.kind, sign > 0 ? 'overlap' : 'none', id)
        assert.equal(expected.points.length, sign > 0 ? 2 : 0, id)
      }
    }
  }

  // The short side controls a gap. Only its t=1 end admits e+e² when
  // the relative tolerance e dominates, because e+e² < e/(1-e).
  const sides = [['segment', 0], ['segment', 1], ['ray', 0]]
  for (const [m, i] of sides) for (const [n, j] of sides) {
    if (m === 'ray' && n === 'ray') continue
    for (const limit of ['abs', 'rel']) for (const k of [0, 1, 2, 3, 4, 5]) for (const swap of [0, 1]) {
      const { id, expected } = requireCase(LL, `segment-gap-${limit}-${k}-${m}-${n}-${i}-${j}-${swap}`)
      if (k === 0) {
        // Positive spans retain the existing first-operand merge threshold.
        assert.equal(expected.kind, swap ? 'point' : 'overlap', id)
      } else {
        const touches = k <= 3 || (k === 4 && limit === 'rel' && i === 1)
        assert.equal(expected.kind, touches ? 'point' : 'none', id)
      }
    }
  }
  for (const swap of [0, 1]) {
    const { id, expected } = requireCase(LL, 'constant-gap-' + swap)
    assert.deepEqual(expected, {
      kind: 'point', points: [[1, 0]], parametersA: [swap ? 0 : 1.5], parametersB: [],
    }, id)
  }

  // A tolerated contact with a point circle must lie on the point itself.
  // For the inner and outer limits, only the immediately lower tolerance misses.
  for (const swap of [0, 1]) {
    const checkPointCircle = (tag, contact) => {
      const { id, args, expected } = requireCase(CC, `single-zero-${tag}-${swap}`)
      assert.equal(args[swap ? 1 : 3], 0, id)
      assert.ok(args[swap ? 3 : 1] > 0, id)
      assert.deepEqual(expected, {
        kind: contact ? 'point' : 'none', points: contact ? [args[swap ? 0 : 2]] : [],
        parametersA: [], parametersB: [],
      }, id)
    }
    checkPointCircle('default-origin', true)
    checkPointCircle('default-max', true)
    for (const k of [0, 1, 2]) {
      for (const tag of ['origin', 'far', 'max', 'subnormal']) {
        for (const side of ['in', 'out']) checkPointCircle(`${tag}-${side}-${k}`, k !== 0)
      }
    }
  }

  // These families must exercise actual constructions. Matching rejections
  // or empty sets would not test the intended rounding boundaries.
  const scales = Array.from({ length: 12 }, (_, i) => i)
  for (const i of scales) {
    for (const j of [0, 1, 2]) {
      assert.equal(requireCase(ORIENT, `wide-absolute-${i}-${j}`).expected, j === 2 ? 1 : 0)
      assert.equal(requireCase(ORIENT, `wide-relative-${i}-${j}`).expected, j === 2 ? -1 : 0)
    }
  }
  for (const op of [LL, LC, CC]) {
    const families = op === LL ? ['midpoint', 'parameter'] : ['cancel', 'tangent']
    const variants = op === LL ? [0, 1, 2] : [0, 1]
    for (const tag of series('wide', families, scales, variants)) {
      const { id, expected } = requireCase(op, tag)
      assert.equal(expected.kind, 'point', id)
      assert.equal(expected.points.length, op === LL ? 1 : 2, id)
    }
  }
}

// The point-circle audit uses independent rational comparisons and supplies
// one row per unordered pair. Verify coverage before expanding both orders.
function pointCircleCases(rows) {
  const seen = new Set()
  const records = []
  let contacts = 0, onLimit = 0, oneGateOnly = 0, centralOverrides = 0, negativeZeros = 0
  for (const [i, { group, c, p, r, a, b, tag, hit, gap, height }] of rows.entries()) {
    const id = `${CC}/point-circle-${group}-${i}`
    assert.ok([c, p].every(v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)), id)
    assert.ok([r, a, b].every(x => Number.isFinite(x) && x > 0), id)
    const key = diagnostic([c, p, r, a, b])
    assert.ok(!seen.has(key), 'Duplicate pair ' + id)
    seen.add(key)
    negativeZeros += [...c, ...p].filter(x => Object.is(x, -0)).length
    assert.match(tag, /^(exact|(central|inner|outer)-(hit|miss))$/)
    assert.equal(hit, tag === 'exact' || tag.endsWith('-hit'), id)
    assert.ok([gap, height].every(x => [-1, 0, 1].includes(x)), id)
    const bothPass = gap <= 0 && height <= 0
    if (tag.startsWith('central-')) {
      // For d <= epsilon the radius check takes precedence over both gates.
      if (hit !== bothPass) centralOverrides++
    } else {
      assert.equal(hit, bothPass, id)
      if ((gap <= 0) !== (height <= 0)) oneGateOnly++
      if (hit && (gap === 0 || height === 0)) onLimit++
    }
    if (hit) contacts++
    const expected = {
      kind: hit ? 'point' : 'none', points: hit ? [p.map(x => x + 0)] : [],
      parametersA: [], parametersB: [],
    }
    const zero = i % 2 ? 0 : -0
    const options = { tolerance: { absolute: a, relative: b } }
    records.push({ id: id + '-0', op: CC, args: [c, r, p, zero], options, expected })
    records.push({ id: id + '-1', op: CC, args: [p, zero, c, r], options, expected })
  }
  assert.deepEqual({ pairs: seen.size, contacts, onLimit, oneGateOnly, centralOverrides, negativeZeros },
    { pairs: 4838, contacts: 3104, onLimit: 192, oneGateOnly: 1519, centralOverrides: 106, negativeZeros: 192 })
  return records
}

function loadOracle() {
  const python = process.env.KJDRAW_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3')
  const file = values['point-circles'] ? './point_circles.py' : './oracle.py'
  const script = fileURLToPath(new URL(file, import.meta.url))
  const child = spawnSync(python, ['-B', script], {
    encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024,
  })
  if (child.error) throw child.error
  assert.equal(child.status, 0, child.stderr || 'Python oracle failed')
  const records = JSON.parse(child.stdout)
  if (values['point-circles']) return pointCircleCases(records)
  validateCoverage(records)
  return records
}

// Match the entire message for this operation and backend, including the
// raw WASM adapter's operation prefix and the full reason for error code 7.
function validationMessages(op, { label, points, direction, radius } = {}) {
  const js = new Map()
  const wasm = new Map()
  const raw = reason => `KJCore ${op} failed: ${reason}`
  for (const key of toleranceKeys) {
    js.set(`${key} tolerance must be a positive finite number`, 'InvalidTolerance')
  }
  wasm.set(raw('invalid tolerance'), 'InvalidTolerance')
  if (op === ORIENT) return { js, wasm }

  if (direction) {
    js.set(direction, 'DegenerateDirection')
    wasm.set(raw('degenerate direction'), 'DegenerateDirection')
  }
  if (radius) {
    js.set(radius, 'InvalidRadius')
    wasm.set(raw('invalid radius'), 'InvalidRadius')
  }
  const unrepresentable = 'intersection cannot be represented by distinct finite points'
  js.set(`${label} ${unrepresentable}`, 'UnrepresentableIntersection')
  wasm.set(raw(`${unrepresentable} and finite parameters`), 'UnrepresentableIntersection')
  js.set('point must contain finite x/y coordinates', 'NonFiniteCoordinate')
  wasm.set(raw('non-finite coordinate'), 'NonFiniteCoordinate')
  for (const point of points) {
    wasm.set(`${point} must contain finite x/y coordinates`, 'NonFiniteCoordinate')
    wasm.set(`${point} must be a finite 2D point`, 'NonFiniteCoordinate')
  }
  return { js, wasm }
}

const validationErrors = {
  [ORIENT]: validationMessages(ORIENT),
  [LL]: validationMessages(LL, {
    label: 'Line-line', points: ['a0', 'a1', 'b0', 'b1'],
    direction: 'Line intersection requires non-zero directions',
  }),
  [LC]: validationMessages(LC, {
    label: 'Line-circle', points: ['start', 'end', 'center'],
    direction: 'Line-circle intersection requires a non-zero line',
    radius: 'Circle radius must be non-negative',
  }),
  [CC]: validationMessages(CC, {
    label: 'Circle-circle', points: ['centerA', 'centerB'],
    radius: 'Circle radii must be non-negative',
  }),
}

function validationResult({ op, options }, backend, message) {
  const reason = validationErrors[op][backend].get(message)
  if (reason === 'InvalidTolerance' && backend === 'js') {
    const key = toleranceKeys.find(key => options?.tolerance?.[key] <= 0)
    if (!key || !message.startsWith(key + ' ')) return { exception: message }
  }
  return reason ? { error: reason } : { exception: message }
}

// These fields belong to the rejection protocol, never to an SDK return value.
function sdkReturn(value) {
  return value != null && (Object.hasOwn(value, 'error') || Object.hasOwn(value, 'validationMessage'))
    ? { unexpectedReturn: value } : value
}

function evaluate(api, input) {
  const { op, args, options } = input
  let value
  try {
    value = api[op](...args, options)
  } catch (error) {
    if (error instanceof sdk.KJValidationError) {
      return validationResult(input, api === sdk ? 'js' : 'wasm', error.message)
    }
    return { exception: String(error) }
  }
  return sdkReturn(value)
}

function runJs(cases) {
  assert.equal(sdk.getGeometryBackendStatus().mode, 'reference')
  return cases.map(input => evaluate(sdk, input))
}

async function runWasm(cases, report) {
  if (wasmFile.error) throw wasmFile.error
  report.wasmSha256 = createHash('sha256').update(wasmFile.bytes).digest('hex')
  const { instance } = await WebAssembly.instantiate(wasmFile.bytes)
  for (const name of requiredWasmExports) {
    assert.equal(typeof instance.exports[name], 'function', `KJCore WASM is missing ${name}`)
  }
  const wasm = sdk.createWasmGeometryBackend(instance)
  assert.equal(wasm.authoritative, true)
  assert.equal(wasm.abi, sdk.KJCORE_WASM_ABI)
  // Direct calls keep the SDK registry unchanged and rule out JS fallback.
  return cases.map(input => evaluate(wasm, input))
}

function compare(records, results) {
  assert.ok(Array.isArray(results), 'Backend must return an array')
  assert.equal(results.length, records.length, 'Backend result count mismatch')
  const operations = {}
  const rejected = { expected: {}, actual: {} }
  const differences = []
  for (const [i, { id, op, expected }] of records.entries()) {
    const actual = results[i]
    const row = operations[op] ??= {
      cases: 0, matchedResults: 0, points: 0, parametersA: 0, parametersB: 0,
      expectedRejects: 0, matchedRejects: 0, mismatches: 0,
    }
    row.cases++
    if (expected.error) {
      row.expectedRejects++
      rejected.expected[expected.error] = (rejected.expected[expected.error] ?? 0) + 1
    }
    if (actual?.error) {
      rejected.actual[actual.error] = (rejected.actual[actual.error] ?? 0) + 1
    }
    // Full SDK shape, order, both parameter arrays and signed zero. No
    // geometric epsilon is applied to already rounded binary64 outputs.
    if (!isDeepStrictEqual(expected, actual)) {
      row.mismatches++
      differences.push({ id, expected, actual })
    } else if (expected.error) {
      row.matchedRejects++
    } else {
      row.matchedResults++
      if (expected.points) {
        row.points += expected.points.length
        row.parametersA += expected.parametersA.length
        row.parametersB += expected.parametersB.length
      }
    }
  }
  return { operations, rejected, differences }
}

function diagnostic(value) {
  // Preserve numeric failure details which JSON.stringify would turn into 0 or null.
  return JSON.stringify(value, (_, x) => {
    if (Object.is(x, -0)) return '-0'
    return typeof x === 'number' && !Number.isFinite(x) ? String(x) : x
  })
}

const records = loadOracle()
// Record the signed zeros before any backend-specific input conversion.
// A result alone may not expose a lost sign (for example, an exact origin).
const signedZeros = records.flatMap(({ args }, i) =>
  args.flat().flatMap((x, j) => Object.is(x, -0) ? [[i, j]] : []))
const inputs = records.map(({ op, args, options }) => ({ op, args, options }))
// Take one snapshot for both runtimes. A read failure must not suppress JS reports.
const wasmFile = await readFile(wasmPath).then(bytes => ({ bytes }), error => ({ error }))
const backends = { JS: runJs, WASM: runWasm }
if (values.native) {
  backends.native = async cases => {
    const { runNative } = await import('../precision-native.mjs')
    return runNative(cases)
  }
}
if (values.browser) {
  // Run both paths in the same isolated page. Each gets a separate copy
  // of the inputs; only SDK validation messages are classified as refusals.
  let batch
  for (const backend of ['js', 'wasm']) {
    backends[`browser-${backend}`] = async (cases, report) => {
      batch ??= runBrowserBatch(cases, wasmFile.bytes)
      const output = await batch
      if (backend === 'wasm') {
        if (wasmFile.error) throw wasmFile.error
        report.wasmSha256 = output.wasmSha256
        if (output.wasmFailure) throw new Error(output.wasmFailure)
        assert.equal(report.wasmSha256, reports.WASM.wasmSha256, 'Browser and Node WASM SHA-256 differ')
      }
      const results = output[backend]
      return results.map((result, i) => {
        if (typeof result?.validationMessage === 'string' && Object.hasOwn(result, 'validationMessage') &&
            Reflect.ownKeys(result).length === 1) {
          return validationResult(cases[i], backend, result.validationMessage)
        }
        return sdkReturn(result)
      })
    }
  }
}

const reports = {}
for (const [name, run] of Object.entries(backends)) {
  const report = reports[name] = {}
  try {
    const cases = structuredClone(inputs)
    for (const [i, j] of signedZeros) {
      assert.ok(Object.is(cases[i].args.flat()[j], -0), `${records[i].id}: lost -0 at coordinate ${j}`)
    }
    const results = await run(cases, report)
    Object.assign(report, compare(records, results))
    if (report.differences.length) process.exitCode = 1
    if (!values.json) {
      console.log(name, records.length, 'cases,', report.differences.length, 'mismatches')
      console.table(report.operations)
      console.log('Rejections', report.rejected)
      for (const diff of report.differences) console.error(name, diagnostic(diff))
    }
  } catch (error) {
    process.exitCode = 1
    report.failure = String(error)
    if (!values.json) console.error(name, error)
  }
}
if (values.json) console.log(diagnostic(reports))
