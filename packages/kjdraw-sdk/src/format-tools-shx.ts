import { KJValidationError } from './errors.js'

type Point = [number, number]
type Glyph = { advance: number; paths: Point[][] }
type Font = {
  name: string
  cap: number
  unicode: boolean
  records: Map<number, Uint8Array>
  cache: Map<number, Glyph>
  cachedPoints: number
}
type Style = Readonly<Record<string, unknown>>
const fonts = new Map<string, Font>()
const key = (value: unknown) =>
  String(value ?? '')
    .split(/[\\/]/)
    .at(-1)!
    .trim()
    .toLowerCase()
function fail(reason: string): never {
  throw new KJValidationError('SHX: ' + reason)
}
const directions = [
  [1, 0],
  [1, 0.5],
  [1, 1],
  [0.5, 1],
  [0, 1],
  [-0.5, 1],
  [-1, 1],
  [-1, 0.5],
  [-1, 0],
  [-1, -0.5],
  [-1, -1],
  [-0.5, -1],
  [0, -1],
  [0.5, -1],
  [1, -1],
  [1, -0.5],
] as const

/** Read a local compiled shapes or unifont file. No network lookup or font embedding. */
function parseFont(filename: string, input: ArrayBuffer | Uint8Array): Font {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (bytes.length > 16 * 1024 ** 2 || !key(filename)) fail('invalid file or file exceeds 16 MiB')
  const end = bytes.indexOf(26)
  const header = new TextDecoder().decode(bytes.subarray(0, end)).trim()
  const unicode = header === 'AutoCAD-86 unifont 1.0'
  if (end < 0 || (!unicode && !/^AutoCAD-86 shapes 1\.[01]$/.test(header)))
    fail('expected AutoCAD shapes 1.0/1.1 or unifont 1.0')
  const records = new Map<number, Uint8Array>()
  let offset = end + 1
  const word = () => {
    if (offset + 2 > bytes.length) fail('truncated index')
    offset += 2
    return bytes[offset - 2]! + bytes[offset - 1]! * 256
  }
  const read = (id: number, size: number) => {
    if (!size || offset + size > bytes.length || records.has(id)) fail('invalid glyph record ' + id)
    const entry = bytes.subarray(offset, offset + size),
      start = entry.indexOf(0)
    if (start < 0 || start + 1 >= size) fail('invalid glyph name')
    records.set(id, entry.slice(start + 1))
    offset += size
  }
  if (unicode) {
    const count = word()
    for (let i = 0; i < count; i++) read(word(), word())
    if (offset !== bytes.length) fail('unexpected data after unifont records')
  } else {
    const first = word(),
      last = word(),
      count = word()
    const entries = Array.from({ length: count }, () => [word(), word()] as const)
    if (entries[0]?.[0] !== first || entries.at(-1)?.[0] !== last) fail('bad shape index')
    for (const [id, size] of entries) read(id, size)
    if (new TextDecoder().decode(bytes.subarray(offset, offset + 3)) !== 'EOF') fail('missing EOF')
  }
  const cap = records.get(0)?.[0]
  if (!cap || records.size < 2) fail('missing font definition')
  records.delete(0)
  return { name: key(filename), cap, unicode, records, cache: new Map(), cachedPoints: 0 }
}

function glyph(font: Font, id: number): Glyph {
  const previous = font.cache.get(id)
  if (previous) return previous
  const paths: Point[][] = [],
    stack: Point[] = []
  let x = 0,
    y = 0,
    scale = 1,
    pen = true,
    points = 0,
    budget = 32768
  let current: Point[] | undefined
  const move = (nx: number, ny: number, draw = pen) => {
    if (!(Math.max(Math.abs(nx), Math.abs(ny)) < 1e8) || ++points > 32768)
      fail('glyph geometry exceeds limits')
    if (!draw) current = undefined
    else if (nx !== x || ny !== y) {
      if (!current) {
        current = [[x, y]]
        paths.push(current)
      }
      current.push([nx, ny])
    }
    x = nx
    y = ny
  }
  const arc = (radius: number, angle: number, sweep: number) => {
    const cx = x - radius * Math.cos(angle),
      cy = y - radius * Math.sin(angle)
    const steps = Math.max(1, Math.ceil((Math.abs(sweep) * 16) / Math.PI))
    for (let i = 1; i <= steps; i++) {
      const a = angle + (sweep * i) / steps
      move(cx + radius * Math.cos(a), cy + radius * Math.sin(a))
    }
  }
  const displace = (dx: number, dy: number, b: number) => {
    dx *= scale
    dy *= scale
    if (!b || !pen) return move(x + dx, y + dy)
    const t = (1 - b * b) / (4 * b),
      rx = -dx / 2 + dy * t,
      ry = -dy / 2 - dx * t
    arc(Math.hypot(rx, ry), Math.atan2(ry, rx), 4 * Math.atan(b))
  }
  function run(code: number, depth: number) {
    if (depth > 16) fail('nested shape recursion')
    const program = font.records.get(code) ?? fail('missing glyph U+' + code.toString(16))
    let index = 0,
      skip = false
    const byte = () => program[index++] ?? fail('truncated glyph ' + code)
    const signed = () => (byte() << 24) >> 24
    while (--budget > 0) {
      const op = byte(),
        active = !skip
      skip = false
      if (!op) return
      if (op >= 16) {
        const d = directions[op & 15]!,
          n = op >> 4
        if (active) displace(n * d[0], n * d[1], 0)
      } else if (op <= 2) {
        if (active) pen = op === 1
      } else if (op <= 4) {
        const factor = byte()
        if (active) {
          if (!factor) fail('invalid scale')
          scale *= op === 3 ? 1 / factor : factor
        }
      } else if (op === 5) {
        if (active) stack.push([x, y])
      } else if (op === 6) {
        if (active) move(...(stack.pop() ?? fail('invalid location stack')), false)
      } else if (op === 7) {
        const nested = byte() + (font.unicode ? 256 * byte() : 0)
        if (active) run(nested, depth + 1)
      } else if (op === 8 || op === 9 || op === 12 || op === 13) {
        do {
          const dx = signed(),
            dy = signed()
          if (op % 2 && !dx && !dy) break
          const bulge = op >= 12 ? signed() / 127 : 0
          if (active) displace(dx, dy, bulge)
        } while (op % 2)
      } else if (op === 10 || op === 11) {
        const from = op === 11 ? byte() / 256 : 0,
          to = op === 11 ? (byte() || 256) / 256 : 1
        const radius = (op === 11 ? 256 * byte() + byte() : byte()) * scale
        const flags = byte(),
          dir = flags & 128 ? -1 : 1
        if (active)
          arc(
            radius,
            ((((flags >> 4) & 7) + dir * from) * Math.PI) / 4,
            (dir * ((flags & 15 || 8) - 1 + to - from) * Math.PI) / 4,
          )
      } else if (op === 14)
        skip = true // Vertical-only instruction
      else fail('unknown opcode ' + op)
    }
    fail('glyph instruction limit')
  }
  run(id, 0)
  const result = { advance: x, paths }
  if (font.cachedPoints + points <= 250000) {
    font.cachedPoints += points
    font.cache.set(id, result)
  }
  return result
}

export function inspectShxFont(filename: string, input: ArrayBuffer | Uint8Array) {
  const font = parseFont(filename, input)
  const sample = font.records.has(65) ? 65 : font.records.keys().next().value!
  return {
    name: font.name,
    capHeight: font.cap,
    glyphCount: font.records.size,
    unicode: font.unicode,
    sample,
    paths: glyph(font, sample).paths,
  }
}

export function registerShxFont(filename: string, input: ArrayBuffer | Uint8Array) {
  const font = parseFont(filename, input)
  glyph(font, font.records.has(65) ? 65 : font.records.keys().next().value!)
  if (!fonts.has(font.name) && fonts.size >= 16) fail('unload a local font before adding more')
  fonts.set(font.name, font)
  return {
    name: font.name,
    capHeight: font.cap,
    glyphCount: font.records.size,
    unicode: font.unicode,
  }
}

export function unregisterShxFont(filename: string) {
  return fonts.delete(key(filename))
}

export function shxTextPaths(style: Style, text: string, height: number, measureOnly = false) {
  const font = fonts.get(key(style.fontFile))
  if (!font) return null
  const scale = height / font.cap,
    paths: Point[][] = []
  let advance = 0,
    points = 0
  for (const c of text) {
    const id = c.codePointAt(0)!
    if (!font.records.has(id)) return null
    const item = glyph(font, id)
    if (!measureOnly)
      for (const path of item.paths) {
        if ((points += path.length) > 500000) fail('text exceeds vertex limit')
        paths.push(path.map(([x, y]) => [advance + x * scale, y * scale]))
      }
    advance += item.advance * scale
  }
  return { paths, advance }
}

export function measureShxText(style: Style, text: string, height: number): number | null {
  try {
    return shxTextPaths(style, text, height, true)?.advance ?? null
  } catch {
    return null
  }
}

export function drawShxText(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  style: Style,
  text: string,
  x: number,
  y: number,
  pixelHeight: number,
): boolean {
  let shape
  try {
    shape = shxTextPaths(style, text, pixelHeight)
  } catch {
    return false
  }
  if (!shape) return false
  ctx.save()
  try {
    ctx.strokeStyle = ctx.fillStyle
    ctx.lineWidth = Math.max(0.65, pixelHeight / 18)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.setLineDash([])
    ctx.beginPath()
    for (const path of shape.paths)
      path.forEach(([a, b], i) => (i ? ctx.lineTo(x + a, y - b) : ctx.moveTo(x + a, y - b)))
    ctx.stroke()
  } finally {
    ctx.restore()
  }
  return true
}
