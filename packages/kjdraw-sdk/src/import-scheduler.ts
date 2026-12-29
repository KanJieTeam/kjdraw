// Internal identity token. A public transaction using the same source label
// must still run ordinary validation on its caller-supplied data.
const imports = new WeakSet<object>()

export function dxfImportTransaction(signal?: AbortSignal) {
  const options = Object.freeze({ source: 'adapter:dxf-ascii', signal })
  imports.add(options)
  return options
}

export function isDxfImport(options: object): options is { signal: AbortSignal | undefined } {
  return imports.has(options)
}

// Queue an ordinary task. Chaining boosted scheduler.yield continuations can
// starve timers and animation frames even if each slice takes only a few ms.
export function yieldImportTask(): Promise<void> {
  if (typeof window === 'undefined' || typeof MessageChannel === 'undefined') {
    return new Promise(resolve => setTimeout(resolve, 0))
  }
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      port2.close()
      resolve()
    }
    port2.postMessage(null)
  })
}
