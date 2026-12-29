import { readdir } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url))
const requestedConcurrency = process.env.KJDRAW_TEST_CONCURRENCY?.trim()
const testConcurrency = requestedConcurrency === undefined ? Math.min(4, availableParallelism()) : Number(requestedConcurrency)
if (requestedConcurrency !== undefined && (!/^\d+$/.test(requestedConcurrency) || !Number.isSafeInteger(testConcurrency) || testConcurrency < 1 || testConcurrency > 64)) {
  console.error('KJDRAW_TEST_CONCURRENCY must be an integer from 1 to 64.')
  process.exit(1)
}
for (const script of ['scripts/build-docs-site.mjs', 'scripts/build-api-docs.mjs']) {
  const generated = spawnSync(process.execPath, [script], { cwd: root, stdio: 'inherit' })
  if (generated.status !== 0) process.exit(generated.status ?? 1)
}
const dir = 'packages/kjdraw-sdk/test'
const tests = (await readdir(new URL(`../${dir}/`, import.meta.url))).filter(x => x.endsWith('.test.mjs')).map(x => `${dir}/${x}`)
const integrationTests = (await readdir(new URL('../tests/', import.meta.url)))
  .filter(x => x.endsWith('.spec.mjs')).map(x => `tests/${x}`)
// Its existing 5000 ms proposal assertion measures one compiler, not contention
// from unrelated test workers. Keep the complete file and unchanged assertion.
const isolatedTest = `${dir}/agent-geology-section.test.mjs`
const inventory = [...tests, ...integrationTests]
if (inventory.filter(file => file === isolatedTest).length !== 1) {
  console.error(`Timing-sensitive SDK test inventory must include ${isolatedTest} exactly once.`)
  process.exit(1)
}
if (new Set(inventory).size !== inventory.length) {
  console.error('Node test inventory contains duplicate paths.')
  process.exit(1)
}
const remainingTests = inventory.filter(file => file !== isolatedTest)
const reporters = process.env.GITHUB_ACTIONS === 'true'
  ? ['--test-reporter=spec', '--test-reporter=./scripts/github-test-reporter.mjs', '--test-reporter-destination=stdout', '--test-reporter-destination=stdout']
  : []
const concurrency = [`--test-concurrency=${testConcurrency}`]
const isolated = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...reporters, isolatedTest], { cwd: root, stdio: 'inherit' })
// A first-phase failure must remain a failure, but must not omit the other tests.
// Windows limits CreateProcess to 32,767 UTF-16 units. Reserve space for
// the executable, reporters and quoting, while preserving inventory order.
const budget = process.platform === 'win32' ? 27000 : Infinity
let status = isolated.status ?? 1
for (let start = 0; start < remainingTests.length;) {
  let end = start, length = 0
  do {
    length += remainingTests[end++].length + 3
  } while (end < remainingTests.length && length + remainingTests[end].length + 3 <= budget)
  const batch = remainingTests.slice(start, end)
  const result = spawnSync(process.execPath, ['--test', ...concurrency, ...reporters, ...batch], { cwd: root, stdio: 'inherit' })
  if (result.error) console.error(result.error)
  if (status === 0) status = result.status ?? 1
  start = end
}
process.exit(status)
