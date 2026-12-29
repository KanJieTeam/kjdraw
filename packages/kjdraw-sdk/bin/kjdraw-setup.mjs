import { access, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { delimiter, join, isAbsolute } from 'node:path'
import { connectWorkspace, projectTargets } from './kjdraw-connect-apply.mjs'

// Inspect executable names only. Never invoke a third-party CLI or read its
// user profile, credentials or conversation history.
async function found(commands) {
  const suffixes = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : ['']
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(directory)) continue
    for (const command of commands) for (const suffix of suffixes) {
      const file = join(directory, command + suffix)
      try {
        await access(file, constants.X_OK)
        if ((await stat(file)).isFile()) return command
      } catch { /* The PATH entry may be missing or inaccessible. */ }
    }
  }
  return null
}

export async function setup(args) {
  const options = {}
  for (let i = 0; i < args.length; i++) {
    const option = args[i]
    if (!['--client', '--workspace', '--input', '--apply'].includes(option) || Object.hasOwn(options, option)) {
      throw new Error('Expected setup [--client <name> [--workspace <dir>] [--input <drawing>] [--apply]]')
    }
    const value = option === '--apply' ? true : args[++i]
    if (!value || value !== true && value.startsWith('--')) throw new Error('Missing value for ' + option)
    options[option] = value
  }
  const client = options['--client']
  if (!client) {
    if (args.length) throw new Error('Select one --client before configuring a project')
    const clients = await Promise.all(Object.entries(projectTargets).map(async ([id, target]) => ({
      id, name: target.name, commandOnPath: await found(target.commands),
      mcpConfig: target.path ?? null, skill: target.skill ?? null,
    })))
    return { command: 'setup', clients, applied: false, guiVerified: false,
      next: 'Preview with kjdraw setup --client <id>. Append --apply to install in the current project.' }
  }
  if (!Object.hasOwn(projectTargets, client)) throw new Error('Unknown client. Run kjdraw setup to list choices.')
  const target = projectTargets[client]
  const workspace = options['--workspace'] ?? process.cwd()
  const input = options['--input']
  const result = await connectWorkspace({
    workspace, projectTarget: client, apply: options['--apply'] === true,
    ...(input ? { input } : { blank: '.kjdraw/host.kjd', units: 'millimeter' }),
  })
  const drawing = input ?? '.kjdraw/host.kjd'
  return { command: 'setup', client, drawingPath: drawing, commandOnPath: await found(target.commands),
    mcpConfig: target.path ?? null, skill: target.skill ?? null, ...result,
    sharedWith: target.path === '.mcp.json' ? [client === 'claude' ? 'codebuddy' : 'claude'] : [],
    ...(target.path ? {} : {
      binding: 'skill-only',
      readCommand: ['kjdraw', 'agent', 'call', 'cad_read_drawing', '--workspace', workspace, '--input', drawing],
    }),
    next: target.path ? 'Review the project config, then restart the trusted client and check its MCP tool list.'
      : 'Skill only. No file is bound. Use readCommand from this directory with kjdraw on PATH.' }
}
