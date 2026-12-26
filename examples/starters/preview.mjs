// Serve the copyable Vite starters from the same origin as the published SDK.
// Keep the editor external so that its worker and WASM URLs remain intact.
import { readFile, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('../../', import.meta.url))
const sdk = join(root, 'packages/kjdraw-sdk/src')
const entries = { vanilla: 'main.ts', react: 'main.tsx', vue: 'main.ts' }
const editor = { path: '../../../packages/kjdraw-sdk/src/editor.js', external: true }

async function bundle(framework) {
  const result = await build({
    absWorkingDir: root,
    entryPoints: [`examples/starters/${framework}-browser/src/${entries[framework]}`],
    bundle: true, write: false, metafile: true, minify: true,
    format: 'esm', platform: 'browser', target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' },
    plugins: [{
      name: 'published-editor',
      setup(builder) {
        builder.onResolve({ filter: /^@kanjieteam\/kjdraw$/ }, () => editor)
        builder.onResolve({ filter: /^@kanjieteam\/kjdraw\/(react|vue)$/ }, ({ path }) =>
          ({ path: join(sdk, path.split('/').at(-1) + '.js') }))
        builder.onResolve({ filter: /^\.\/editor\.js$/ }, ({ resolveDir }) =>
          relative(sdk, resolveDir) === '' ? editor : undefined)
      },
    }],
  })

  // Carry each bundled dependency's copyright and permission notice into the
  // standalone module. The framework packages share several identical texts.
  const packages = new Set()
  for (const input of Object.keys(result.metafile.inputs)) {
    const match = input.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)
    if (match) packages.add(match[1])
  }
  const licenses = new Map()
  for (const name of [...packages].sort()) {
    const license = (await readFile(join(root, 'node_modules', name, 'LICENSE'), 'utf8')).trim()
    if (!licenses.has(license)) licenses.set(license, [])
    licenses.get(license).push(name)
  }
  const notices = Array.from(licenses, ([text,names]) => `/*! ${names.join(', ')}\n${text.replaceAll('*/','* /')}\n*/\n`)
  return notices.join('') + result.outputFiles[0].text
}

export async function starterFile(framework, file) {
  if (!Object.hasOwn(entries, framework)) throw new Error('Unknown starter')
  if (file === 'starter.js') return bundle(framework)
  if (file !== 'index.html') throw new Error('Unknown starter file')
  const html = await readFile(join(root, `examples/starters/${framework}-browser/index.html`), 'utf8')
  const entry = `./src/${entries[framework]}`
  if (!html.includes(entry)) throw new Error(`Missing starter entry ${entry}`)
  return html.replace(entry, './starter.js')
}

export async function buildStaticStarters(output) {
  for (const name of Object.keys(entries)) {
    for (const file of ['index.html', 'starter.js']) {
      const target = new URL(`examples/starters/${name}-browser/${file}`, output)
      await writeFile(target, await starterFile(name, file))
    }
  }
}
