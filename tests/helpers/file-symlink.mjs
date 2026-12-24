import { symlink } from 'node:fs/promises'

// Unprivileged Windows users may create junctions and hard links but not file symlinks.
export async function createFileSymlink(t, source, target) {
  try {
    await symlink(source, target, 'file')
    return true
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error
    t.skip('Windows denied file symlink creation')
    return false
  }
}
