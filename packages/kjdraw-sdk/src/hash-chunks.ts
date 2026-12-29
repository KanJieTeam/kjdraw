export function createChunkHash() {
  // FNV's 64-bit prime is 2^40 + 435. Two unsigned words preserve exactly the
  // existing modulo-2^64 result without allocating BigInts for every UTF-8 byte.
  let high = 0xcbf29ce4, low = 0x84222325
  function update(bytes: Uint8Array): void {
    for (const byte of bytes) {
      low = (low ^ byte) >>> 0
      const carry = Math.floor(low * 435 / 0x100000000)
      high = (Math.imul(high, 435) + (low << 8) + carry) >>> 0
      low = Math.imul(low, 435) >>> 0
    }
  }
  const finish = () => high.toString(16).padStart(8, '0') + low.toString(16).padStart(8, '0')
  return { update, finish }
}

export function hashChunks(chunks: Iterable<string>): string {
  const hash = createChunkHash(), encoder = new TextEncoder()
  for (const chunk of chunks) hash.update(encoder.encode(chunk))
  return hash.finish()
}
