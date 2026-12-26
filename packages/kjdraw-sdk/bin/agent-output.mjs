import { execFile } from 'node:child_process'
import { link, lstat, readFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

// Same-directory, no-replace publication on Windows volumes without hard
// links. Node rename can overwrite a racing writer, and COPYFILE_EXCL can
// expose a partially copied ledger. File.Move uses a no-replace move for
// these sibling paths. Never interpolate filenames into a shell command.
async function moveNew(stage, destination) {
  const root = process.env.SystemRoot
  if (!root || !isAbsolute(root)) throw new Error('Windows system directory unavailable for exclusive file creation')
  const folder = join(root, 'System32', 'WindowsPowerShell', 'v1.0')
  try {
    await run(join(folder, 'powershell.exe'), [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      'try { [System.IO.File]::Move($env:KJDRAW_STAGE, $env:KJDRAW_TARGET) } catch { exit 1 }',
    ], {
      cwd: folder, windowsHide: true, timeout: 60000,
      env: { SystemRoot: root, WINDIR: root, KJDRAW_STAGE: stage, KJDRAW_TARGET: destination },
    })
  } catch (error) {
    // A timeout or process exit can race the completed move. Treat a
    // consumed stage as uncertain until the caller verifies every byte.
    if (error.killed) {
      try { await lstat(stage) }
      catch (cause) { if (cause?.code === 'ENOENT') return }
    }
    // Keep the collision code used by the session-ledger retry loop.
    if (await lstat(destination).catch(() => null)) {
      throw Object.assign(new Error('Agent output already exists'), { code: 'EEXIST' })
    }
    throw new Error('Exclusive agent output creation failed. Use a hard-link capable volume or enable Windows PowerShell.', { cause: error })
  }
}

// A host must not acknowledge a missing, substituted or incomplete output.
export async function verifyAgentOutput(path, expected) {
  const bytes = Buffer.isBuffer(expected) ? expected : Buffer.from(expected)
  const info = await lstat(path)
  if (info.isSymbolicLink() || !info.isFile() || info.size !== bytes.length ||
      !(await readFile(path)).equals(bytes)) throw new Error('Agent output failed byte verification')
}

// The host owns the parent directory. Only completed, closed staged files
// are published. Callers also remove any remaining staging name.
export async function publishAgentOutput(stage, destination, expected) {
  if (!isAbsolute(stage) || dirname(stage) !== dirname(destination)) throw new Error('Agent output must be staged beside its destination')
  await verifyAgentOutput(stage, expected)
  try {
    await link(stage, destination)
  } catch (error) {
    // Windows reports EISDIR for regular-file hard links on exFAT.
    if (process.platform !== 'win32' ||
        !['EISDIR', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP'].includes(error?.code)) throw error
    await moveNew(stage, destination)
  }
  await verifyAgentOutput(destination, expected)
}
