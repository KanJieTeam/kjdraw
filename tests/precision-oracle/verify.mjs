// Read-only acceptance run. Build products stay outside the shared checkout.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { lab: { type: 'boolean' } } })
const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)))
const sdk = join(root, 'packages/kjdraw-sdk')
const rust = join(root, 'runtime/kjcore-rs')
const published = join(root, 'web/public/kjcore/kjcore.wasm')
const bytes = readFileSync(published)
const sha256 = data => createHash('sha256').update(data).digest('hex')
const wasmSha256 = sha256(bytes)
const temp = realpathSync(tmpdir())
const target = join(temp, 'kjcore-precision-verify-' + sha256(root).slice(0, 12))
const env = {
  ...process.env, CARGO_TARGET_DIR: target, CARGO_INCREMENTAL: '0',
  KJDRAW_PYTHON: process.env.KJDRAW_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3'),
  KJDRAW_REQUIRE_DXF_INTEGRATION: '1',
}
// A local test filter or candidate override must not change acceptance coverage.
const overrides = new Set(['NODE_OPTIONS', 'KJCORE_PRECISION_BASELINE', 'KJCORE_PRECISION_WASM', 'FORCE_COLOR'])
for (const key of Object.keys(env)) if (overrides.has(key.toUpperCase())) delete env[key]

function run(label, args, cwd = root, program = process.execPath) {
  console.error('[precision]', label)
  const child = spawnSync(program, args, {
    cwd, env, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024,
  })
  if (child.error) throw child.error
  if (child.status !== 0) {
    const failure = child.stdout.search(/^not ok /m)
    const details = failure < 0 ? child.stdout.slice(-4000) : child.stdout.slice(failure, failure + 4000)
    throw new Error(`${label} exited with ${child.status ?? child.signal}\n${details}\n${child.stderr.slice(-4000)}`)
  }
  return child.stdout
}

function checkSdk() {
  const modules = ['intersections', 'primitive-input', 'wasm', 'dyadic-ratio', 'vector2', 'measure'].map(name => 'geometry/' + name)
  run('SDK JavaScript', ['scripts/build-typescript.mjs', '--check', '--only=' + modules.join(',')])
  const work = mkdtempSync(join(temp, 'kjcore-precision-types-'))
  try {
    const config = join(work, 'tsconfig.json')
    const outDir = join(work, 'types')
    writeFileSync(config, JSON.stringify({
      extends: join(sdk, 'tsconfig.declarations.json'),
      include: modules.map(name => join(sdk, 'src', name + '.ts')),
      compilerOptions: { outDir },
    }))
    run('SDK types', ['node_modules/typescript/bin/tsc', '-p', config])
    for (const name of modules) {
      const generated = readFileSync(join(outDir, name + '.d.ts'))
      assert.ok(generated.equals(readFileSync(join(sdk, 'types', name + '.d.ts'))), 'Stale ' + name + '.d.ts')
    }
    return modules
  } finally {
    assert.equal(dirname(realpathSync(work)), temp)
    rmSync(work, { recursive: true })
  }
}

function checkRust() {
  const cargo = (...args) => run('cargo ' + args.join(' '), [...args, '--locked', '--offline'],
    rust, env.KJDRAW_CARGO ?? 'cargo')
  const packages = ['-p', 'kjcore', '-p', 'kjcore-wasm']
  run('rustfmt', [
    '--edition', '2021', '--check', '--config', 'skip_children=true',
    'crates/kjcore/src/lib.rs', 'crates/kjcore/src/geometry.rs', 'crates/kjcore/src/geometry/dyadic.rs',
    'crates/kjcore/src/geometry/filters.rs', 'crates/kjcore/src/geometry/primitives.rs',
    'crates/kjcore/tests/measurement_precision.rs', 'crates/kjcore/tests/adaptive_predicates.rs', 'crates/kjcore/examples/precision_oracle.rs',
    'crates/kjcore-wasm/src/lib.rs',
  ], rust, 'rustfmt')
  cargo('check', ...packages, '--all-targets')
  const counts = {}
  for (const profile of ['debug', 'release']) {
    const output = cargo('test', ...packages, '--quiet', ...(profile === 'release' ? ['--release'] : []))
    const suites = [...output.matchAll(/^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out/gm)]
    assert.ok(suites.length > 0, 'Missing Rust test summaries')
    for (const suite of suites) assert.ok(suite.slice(2).every(n => n === '0'), suite[0])
    counts[profile] = suites.reduce((total, suite) => total + Number(suite[1]), 0)
    assert.ok(counts[profile] >= 91, 'Incomplete Rust suite in ' + profile)
  }
  cargo('build', '-p', 'kjcore-wasm', '--target', 'wasm32-unknown-unknown', '--release')
  const rebuilt = readFileSync(join(target, 'wasm32-unknown-unknown/release/kjcore_wasm.wasm'))
  assert.ok(rebuilt.equals(bytes), 'Rebuilt WASM differs from public WASM, rebuilt SHA-256 ' + sha256(rebuilt))
  return counts
}

function test(label, minimum, files) {
  const output = run(label, ['--test', '--test-reporter=tap', ...files])
  const count = key => Number(output.match(new RegExp('^# ' + key + ' (\\d+)', 'm'))?.[1])
  assert.ok(count('tests') >= minimum, `${label} ran ${count('tests')} tests, expected at least ${minimum}`)
  assert.equal(count('pass'), count('tests'), label)
  for (const key of ['fail', 'cancelled', 'skipped', 'todo']) assert.equal(count(key), 0, label + ' ' + key)
  return count('pass')
}

function checkOracle({ pointCircles = false } = {}) {
  const reports = JSON.parse(run(pointCircles ? 'point-circle audit' : 'five-way oracle', [
    'tests/precision-oracle/run.mjs', '--native', '--browser', '--json',
    ...(pointCircles ? ['--point-circles'] : []),
  ]))
  const paths = ['JS', 'WASM', 'native', 'browser-js', 'browser-wasm']
  for (const name of paths) {
    const report = reports[name]
    assert.deepEqual(report.differences, [], name)
    assert.deepEqual(report.operations, reports.JS.operations, name)
    assert.deepEqual(report.rejected.actual, report.rejected.expected, name)
    assert.deepEqual(report.rejected.expected, reports.JS.rejected.expected, name)
    if (name === 'WASM' || name === 'browser-wasm') assert.equal(report.wasmSha256, wasmSha256, name)
  }
  const { operations, rejected } = reports.JS
  const required = pointCircles ? ['intersectCircleCircle2']
    : ['orientation2', 'intersectLineLine2', 'intersectLineCircle2', 'intersectCircleCircle2']
  for (const op of required) {
    const row = operations[op]
    assert.ok(row.matchedResults > 0 && row.mismatches === 0, op)
    assert.equal(row.matchedRejects, row.expectedRejects, op)
    assert.equal(row.matchedResults + row.matchedRejects, row.cases, op)
  }
  if (pointCircles) {
    const row = operations.intersectCircleCircle2
    assert.equal(row.matchedResults, 9676)
    assert.equal(row.points, 6208)
    assert.equal(row.matchedRejects, 0)
  }
  return { paths, operations, rejected: rejected.actual }
}

function checkLab() {
  const dir = join(root, '../exact-check-lab/large46')
  // The frozen script resolves SDK imports and public WASM relative to ../../kjdraw.
  assert.equal(realpathSync(join(realpathSync(dir), '../../kjdraw')), root, 'Lab points to a different checkout')
  const output = run('large46', ['algebraic-large-winding.predicates.mjs', '--strict'], dir)
  // Parse the JSON result blocks, independent of Node's object display format.
  const blocks = output.match(/^\{\s*"backend":[\s\S]*?^\}/gm) ?? []
  const results = blocks.map(block => JSON.parse(block))
  assert.deepEqual(results, ['reference', 'wasm'].map(backend => ({ backend, count: 13, wrong: [] })))
  return { perBackend: results[0].count, jsWrong: results[0].wrong.length, wasmWrong: results[1].wrong.length }
}

const sdkModules = checkSdk()
const rustTests = checkRust()
const nodeTests = {
  precision: test('precision tests', 315, [
    'adaptive-predicates', 'line-circle-precision', 'closest-circle-precision', 'precision-wasm-abi',
    'precision-mixed-scales', 'precision-exchange', 'precision-filter', 'precision-measure',
  ].map(name => 'tests/' + name + '.spec.mjs')),
  registeredWasm: test('registered WASM', 13, ['tests/precision-oracle/registered-line-circle.mjs']),
  sdk: test('SDK regressions', 120, [
    'circle-intersection-precision', 'geometry', 'rust-kernel-bridge', 'rust-wasm-artifact',
    'snapping-grips', 'ellipse-extend', 'curve-editing-properties', 'curved-editing-commands',
    'curved-editing', 'editing-advanced', 'ellipse-trim', 'native-spline-trim',
    'trim-extend-intervals', 'trim-membership',
  ].map(name => 'packages/kjdraw-sdk/test/' + name + '.test.mjs')),
}
const oracle = checkOracle()
const pointCircles = checkOracle({ pointCircles: true })
const large46 = values.lab ? checkLab() : null
assert.ok(bytes.equals(readFileSync(published)), 'Public WASM changed during verification')
console.log(JSON.stringify({ wasmSha256, sdkModules, rustTests, nodeTests, oracle, pointCircles, large46 }, null, 2))
