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
