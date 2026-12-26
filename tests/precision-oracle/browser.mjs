import { readFile } from 'node:fs/promises'

export const requiredWasmExports = [
  'orientation_2d_with_tolerance', 'line_line_intersection_2d',
  'line_circle_intersection_2d', 'circle_circle_intersection_2d',
  'kjcore_abi_magic', 'kjcore_last_error', 'kjcore_result_len', 'kjcore_result_value',
]

const origin = 'http://127.0.0.1'
const sdkRoot = new URL('../../packages/kjdraw-sdk/src/', import.meta.url)
const modules = [
  'errors.js',
  'geometry/backend.js',
  'geometry/dyadic-ratio.js',
  'geometry/intersections.js',
  'geometry/primitive-input.js',
  'geometry/tolerance.js',
  'geometry/vector2.js',
  'geometry/wasm.js',
]

export async function runBrowser(cases, wasmPath) {
  const output = await runBrowserBatch(cases, await readFile(wasmPath))
  if (output.wasmFailure) throw new Error(output.wasmFailure)
  return output
}

export async function runBrowserBatch(cases, bytes) {
  const { chromium } = await import('playwright')
  // Only these exact URLs are served. No request path is used for a disk lookup.
  const assets = new Map([
    [`${origin}/`, { contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' }],
  ])
  if (bytes) assets.set(`${origin}/kjcore.wasm`, { contentType: 'application/wasm', body: bytes })
  for (const name of modules) {
    assets.set(`${origin}/${name}`, {
      contentType: 'text/javascript',
      body: await readFile(new URL(name, sdkRoot)),
    })
  }

  const browser = await chromium.launch({
    executablePath: process.env.KJDRAW_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
  try {
    const context = await browser.newContext({ offline: true, serviceWorkers: 'block' })
    await context.route('**/*', route => {
      const request = route.request()
      const asset = assets.get(request.url())
      return asset && request.method() === 'GET' ? route.fulfill(asset) : route.abort()
    })
    const page = await context.newPage()
    await page.goto(origin)

    // Send indices separately so a transport that turns -0 into 0 cannot hide the loss.
    const negativeZeros = cases.flatMap(({ args }, i) =>
      args.flat().flatMap((x, j) => Object.is(x, -0) ? [[i, j]] : []))
    return await page.evaluate(async ({ inputs, negativeZeros, requiredExports, hasWasm }) => {
      const js = await import('/geometry/intersections.js')
      const { getGeometryBackendStatus } = await import('/geometry/backend.js')
      const { KJValidationError } = await import('/errors.js')

      if (getGeometryBackendStatus().mode !== 'reference') throw new Error('Expected JS reference backend')

      function run(api, rows) {
        for (const [i, j] of negativeZeros) {
          if (!Object.is(rows[i].args.flat()[j], -0)) throw new Error(`Lost -0 at input ${i}, coordinate ${j}`)
        }
        return rows.map(({ op, args, options }) => {
          let value
          try {
            value = api[op](...args, options)
          } catch (error) {
            if (error instanceof KJValidationError) return { validationMessage: error.message }
            return { exception: String(error) }
          }
          // Only the catch above may emit a validation message, even before serialization.
          return value != null && (Object.hasOwn(value, 'error') || Object.hasOwn(value, 'validationMessage'))
            ? { unexpectedReturn: value } : value
        })
      }

      const output = { js: run(js, structuredClone(inputs)) }
      if (!hasWasm) return output
      try {
        const { createWasmGeometryBackend, KJCORE_WASM_ABI } = await import('/geometry/wasm.js')
        const response = await fetch('/kjcore.wasm')
        if (!response.ok) throw new Error(`KJCore WASM request failed: HTTP ${response.status}`)
        const bytes = await response.arrayBuffer()
        const digest = await crypto.subtle.digest('SHA-256', bytes)
        output.wasmSha256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
        const { instance } = await WebAssembly.instantiate(bytes)
        for (const name of requiredExports) {
          if (typeof instance.exports[name] !== 'function') throw new Error(`KJCore WASM is missing ${name}`)
        }
        // Call the adapter directly so WASM can never fall back to the JS implementation.
        const wasm = createWasmGeometryBackend(instance)
        if (wasm.authoritative !== true || wasm.abi !== KJCORE_WASM_ABI) {
          throw new Error('Expected authoritative KJCore WASM backend with matching ABI')
        }
        output.wasm = run(wasm, inputs)
      } catch (error) {
        output.wasmFailure = error.message || String(error)
      }
      return output
    }, { inputs: cases, negativeZeros, requiredExports: requiredWasmExports, hasWasm: Boolean(bytes) })
  } finally {
    await browser.close()
  }
}
