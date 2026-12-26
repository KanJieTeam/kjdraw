// Optional third backend for the synthetic oracle. Build only kjcore, and
// keep Cargo's output separate from the concurrent WASM and contour builds.
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export function runNative(cases) {
  if (!cases.length) return []
  const input = cases.map(({ op, args, options = {} }) => {
    const { absolute = 1e-9, relative = 1e-12, angular = 1e-10 } = options.tolerance ?? {}
    return [op, options.modeA ?? options.mode ?? 'segment', options.modeB ?? 'segment',
      absolute, relative, angular, ...args.flat()].map(value => Object.is(value, -0) ? '-0' : value).join(' ')
  }).join('\n')
  const child = spawnSync(process.env.KJDRAW_CARGO ?? 'cargo',
    ['run', '--locked', '--offline', '--quiet', '--release', '-p', 'kjcore', '--example', 'precision_oracle'], {
      cwd: fileURLToPath(new URL('../runtime/kjcore-rs/', import.meta.url)),
      env: { ...process.env, CARGO_TARGET_DIR: join(tmpdir(), 'kjcore-native-precision-oracle') },
      input, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024,
    })
  // Cargo can exit during dependency resolution before reading the batch.
  // On Windows the resulting stdin EOF would otherwise hide its diagnostic.
  if (child.error && child.stderr?.trim()) {
    throw new Error(`${child.error.message}: ${child.stderr.trim()}`, { cause: child.error })
  }
  if (child.error) throw child.error
  if (child.status !== 0) throw new Error(`Native oracle driver failed: ${child.stderr}`)
  const results = child.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line))
  if (results.length !== cases.length) throw new Error('Native oracle result count mismatch')
  return results
}
