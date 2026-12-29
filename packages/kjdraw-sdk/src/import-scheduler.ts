// Internal identity token. A public transaction using the same source label
// must still run ordinary validation on its caller-supplied data.
const imports = new WeakSet<object>()
export const attachDxfAttributes = Symbol('DXF INSERT attachment')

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

// Only the JS worker can opt into the compact wire format. Native import,
// public JSON page streams and drawings with cross-record dependencies keep
// their usual validation and transport.
export const collectLinePages = Symbol('DXF independent model lines')
export interface DxfLinePacket {
  type: 'lines'
  metadata: string
  objects: string
  count: number
  prefix: string
  startHandle: string
  layers: string[]
  handles: string[] | null
  coordinates: Float64Array[]
}

export class DxfLinePages {
  readonly packet: DxfLinePacket
  constructor(packet: DxfLinePacket) { this.packet = packet }
  async *[Symbol.asyncIterator]() { yield this.packet.objects }
}
