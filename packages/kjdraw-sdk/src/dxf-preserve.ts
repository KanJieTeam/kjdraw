import { KJValidationError } from './errors.js'
import { yieldImportTask } from './import-scheduler.js'

export interface KJDXFTextEdit {
  readonly handle: string
  /** Exact group 1 value, including leading and trailing spaces. */
  readonly expectedText: string
  readonly text: string
}

export interface KJDXFTextPatch {
  readonly edits: readonly KJDXFTextEdit[]
  readonly version: string
  readonly sourceSha256: string
  readonly outputSha256: string
  readonly sourceBytes: number
  readonly outputBytes: number
}

const maxBytes = 64 * 1024 * 1024
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function fail(reason: string): never {
  throw new KJValidationError('DXF text patch: ' + reason)
}

function plain(value: string): void {
  if (typeof value !== 'string' || !value.trim() || value.length > 255 ||
      /[\x00-\x1f\x7f-\x9f\u2028\u2029\ufeff\\]|%%|%<|>%/.test(value)) {
    fail('expected literal single-line text without fields or formatting')
  }
  const bytes = encoder.encode(value)
  if (bytes.length > 255 || decoder.decode(bytes) !== value) fail('invalid or oversized text')
}

function handleKey(raw: string): string {
  if (typeof raw !== 'string' || !/^[0-9a-f]{1,16}$/i.test(raw)) fail('invalid object handle')
  return raw.toUpperCase().replace(/^0+/, '') || fail('zero handle')
}

function copyEdits(edits: readonly KJDXFTextEdit[]): readonly KJDXFTextEdit[] {
  if (!Array.isArray(edits) || !edits.length || edits.length > 256) fail('expected 1–256 text edits')
  const seen = new Set<string>()
  const result: KJDXFTextEdit[] = []
  for (const edit of edits) {
    if (!edit || typeof edit !== 'object') fail('invalid edit')
    const { handle, expectedText, text } = edit
    const key = handleKey(handle)
    if (seen.has(key)) fail('duplicate target')
    seen.add(key)
    plain(expectedText)
    plain(text)
    if (text === expectedText) fail('replacement must change the text')
    result.push(Object.freeze({ handle: key, expectedText, text }))
  }
  return Object.freeze(result)
}

async function digest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (!globalThis.crypto?.subtle) fail('Web Crypto is required')
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
}

interface Span { start: number; end: number; edit: KJDXFTextEdit }

// Work in byte offsets. Neither line endings nor strings in untouched records
// pass through the writer. Only target spans and handle keys are retained.
async function scan(bytes: Uint8Array, edits: readonly KJDXFTextEdit[], readback: boolean) {
  const targets = new Map(edits.map(edit => [edit.handle, edit]))
  const seen = new Set<string>()
  const spans: Span[] = []
  let cursor = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
  let start = 0, end = 0, tags = 0, lastYield = cursor
  let section = '', record = '', version = ''
  let needVersion = false, needSection = false, entities = false, header = false, eof = false
  let target: KJDXFTextEdit | undefined
  let subclass = '', textClasses = 0
  let sortPairPending = false
  let handles = 0, values = 0, from = 0, to = 0, complex = false

  function nextLine() {
    if (cursor >= bytes.length) fail('missing value line')
    start = cursor
    const lf = bytes.indexOf(10, start)
    end = lf < 0 ? bytes.length : lf
    cursor = lf < 0 ? end : end + 1
    if (lf >= 0 && bytes[end - 1] === 13) end--
    if (end - start > 65536) fail('oversized DXF line')
    for (let i = start; i < end; i++) {
      if (bytes[i] === 13 || bytes[i] === 0) fail('binary or malformed line ending')
    }
  }
  function token() {
    if (end - start > 256) fail('oversized structural token')
    const raw = String.fromCharCode(...bytes.subarray(start, end))
    if (/[^\t\x20-\x7e]/.test(raw)) fail('invalid structural token')
    return raw.trim().toUpperCase()
  }
  function finishRecord() {
    if (!target) return
    if (section !== 'ENTITIES' || record !== 'TEXT' || handles !== 1 || values !== 1 || complex) {
      fail('only standalone ENTITIES TEXT with one handle and one plain value is supported')
    }
    const expected = encoder.encode(readback ? target.text : target.expectedText)
    if (to - from !== expected.length || !expected.every((byte, i) => bytes[from + i] === byte)) {
      fail(readback ? 'readback differs from proposed text' : 'original text mismatch')
    }
    spans.push({ start: from, end: to, edit: target })
  }

  while (cursor < bytes.length) {
    if (cursor - lastYield >= 1024 * 1024 && typeof window !== 'undefined') {
      await yieldImportTask()
      lastYield = cursor
    }
    if (++tags > 8_000_000) fail('tag budget exceeded')
    nextLine()
    if (eof && end === start) continue
    let a = start, b = end
    while (a < b && (bytes[a] === 32 || bytes[a] === 9)) a++
    while (b > a && (bytes[b - 1] === 32 || bytes[b - 1] === 9)) b--
    if (a === b || b - a > 4) fail('invalid group code')
    let code = 0
    for (; a < b; a++) {
      const digit = bytes[a]! - 48
      if (digit < 0 || digit > 9) fail('invalid group code')
      code = code * 10 + digit
    }
    nextLine()
    if (eof) fail('data after EOF')
    if (code === 999) continue
    // Inside AcDbSortentsTable, 331/5 is an entity reference and its draw
    // order key. Either can be zero. Only the object's leading group 5
    // defines its own nonzero handle.
    if (sortPairPending) {
      sortPairPending = false
      if (code === 5) {
        if (!/^[0-9A-F]{1,16}$/.test(token())) fail('invalid sort key')
        continue
      }
    }
    if (needSection) {
      if (code !== 2 || !(section = token())) fail('invalid section name')
      if (section === 'HEADER') {
        if (header || entities) fail('ambiguous HEADER')
        header = true
      }
      if (section === 'ENTITIES') {
        if (entities) fail('duplicate ENTITIES section')
        entities = true
      }
      needSection = false
    } else if (needVersion) {
      if (code !== 1 || !/^AC(1014|1015|1018|1021|1024|1027|1032)$/.test(version = token())) fail('unsupported DXF version')
      needVersion = false
    } else if (code === 0) {
      finishRecord()
      target = undefined
      handles = values = 0
      complex = false
      subclass = ''
      textClasses = 0
      record = token()
      if (record === 'SECTION') {
        if (section) fail('nested section')
        needSection = true
      } else if (record === 'ENDSEC') {
        if (!section) fail('unmatched ENDSEC')
        section = ''
      } else if (record === 'EOF') {
        if (section) fail('unclosed section')
        eof = true
      } else if (!section || !record || section === 'HEADER') fail('unexpected record')
    } else if (!section) fail('tag outside a section')
    else if (section === 'HEADER') {
      if (code === 9 && token() === '$ACADVER') {
        if (version) fail('ambiguous DXF version')
        needVersion = true
      }
    } else if (section === 'OBJECTS' && record === 'SORTENTSTABLE' && code === 100) {
      subclass = token()
    } else if (section === 'OBJECTS' && record === 'SORTENTSTABLE' && handles === 1 &&
               subclass === 'ACDBSORTENTSTABLE' && code === 331) {
      if (!/^[0-9A-F]{1,16}$/.test(token())) fail('invalid sort reference')
      sortPairPending = true
    } else if (code === (record === 'DIMSTYLE' ? 105 : 5)) {
      // DIMSTYLE group 5 is an arrow block name. Its handle is group 105.
      handles++
      const key = handleKey(token())
      const edit = targets.get(key)
      if (edit) {
        if (seen.has(key)) fail('ambiguous object handle')
        seen.add(key)
        target = edit
      }
    } else if (code === 100 && record === 'TEXT') {
      if (values && !textClasses) complex = true
      subclass = token()
      if (subclass === 'ACDBTEXT') textClasses++
    } else if (code === 1) {
      if (subclass && (subclass !== 'ACDBTEXT' || textClasses !== 1)) complex = true
      values++
      from = start
      to = end
    } else if (code === 3 || code === 101 || code === 102 || code === 360) complex = true
  }
  if (!eof || !version || !entities) fail('incomplete DXF structure or missing version')
  if (spans.length !== edits.length) fail('target handle not found')
  if (version < 'AC1021' && edits.some(e => /[^\x20-\x7e]/.test(e.expectedText + e.text))) {
    fail('legacy DXF edits require ASCII text')
  }
  if (!readback && version >= 'AC1021') {
    const check = new TextDecoder('utf-8', { fatal: true })
    try {
      const stride = 256 * 1024
      for (let i = 0; i < bytes.length; i += stride) check.decode(bytes.subarray(i, i + stride), { stream: true })
      check.decode()
    } catch { fail('invalid UTF-8 input') }
  }
  return { version, spans }
}

async function patch(source: Uint8Array, requested: readonly KJDXFTextEdit[], approval?: KJDXFTextPatch) {
  if (!(source instanceof Uint8Array) || source.byteLength > maxBytes) fail('expected up to 64 MiB of DXF bytes')
  // Own both bytes and instructions across every async boundary, even for Node Buffers.
  const bytes = new Uint8Array(source)
  const edits = copyEdits(requested)
  const sourceSha256 = await digest(bytes)
  if (approval && approval.sourceSha256 !== sourceSha256) fail('source changed since preview')
  const { version, spans } = await scan(bytes, edits, false)
  const outputBytes = spans.reduce((n, span) => n + encoder.encode(span.edit.text).length - (span.end - span.start), bytes.length)
  if (outputBytes > maxBytes) fail('output exceeds 64 MiB')
  const output = new Uint8Array(outputBytes)
  let src = 0, dst = 0
  for (const span of spans) {
    output.set(bytes.subarray(src, span.start), dst)
    dst += span.start - src
    const replacement = encoder.encode(span.edit.text)
    output.set(replacement, dst)
    dst += replacement.length
    src = span.end
  }
  output.set(bytes.subarray(src), dst)
  const reopened = await scan(output, edits, true)
  if (reopened.version !== version) fail('unexpected readback version')
  const outputSha256 = await digest(output)
  if (approval && (approval.outputSha256 !== outputSha256 || approval.version !== version ||
      approval.sourceBytes !== bytes.length || approval.outputBytes !== outputBytes)) fail('preview mismatch')
  const plan = Object.freeze({ version, edits, sourceSha256, outputSha256, sourceBytes: bytes.length, outputBytes })
  return { plan, output }
}

/** Preview direct TEXT replacements on original DXF bytes without serializing the drawing. */
export async function previewDXFTextPatch(source: Uint8Array, edits: readonly KJDXFTextEdit[]): Promise<KJDXFTextPatch> {
  return (await patch(source, edits)).plan
}

/** Recheck the reviewed file and return a new byte array. The caller owns approval and persistence. */
export async function applyDXFTextPatch(source: Uint8Array, plan: KJDXFTextPatch): Promise<Uint8Array> {
  if (!plan || !Array.isArray(plan.edits)) fail('invalid preview')
  return (await patch(source, plan.edits, { ...plan })).output
}
