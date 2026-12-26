import { auditRadians } from './algebraic-audit-degrees.mjs'
// Independent reader for synthetic ASCII DXF exchanges. Only ENTITIES contributes
// geometry. Keep the original degree fields even when their radians coincide.
const required = new Map([
  ['LINE', [10, 20, 11, 21]],
  ['CIRCLE', [10, 20, 40]],
  ['ARC', [10, 20, 40, 50, 51]],
])
const plane = new Map([[30, 0], [38, 0], [39, 0], [210, 0], [220, 0], [230, 1]])
const metadata = new Set(['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'OBJECTS'])

function check(ok, message) {
  if (!ok) throw new Error('DXF exchange: ' + message)
}

// Split only on group 0. Empty value lines in SDK tables and blocks occupy
// their own slots, so dropping blank lines would shift every later pair.
function* records(text) {
  check(typeof text === 'string', 'expected text')
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines.at(-1) === '') lines.pop()
  check(lines.length % 2 === 0, 'incomplete group pair')
  let record
  for (let i = 0; i < lines.length; i += 2) {
    const key = lines[i].trim()
    check(/^\d{1,4}$/.test(key) && Number(key) <= 1071, `invalid group code at line ${i + 1}`)
    const code = Number(key), value = lines[i + 1].trim()
    if (code === 0) {
      if (record) yield record
      check(value, 'empty record name')
      record = { name: value, fields: [] }
    } else {
      check(record, 'group outside record')
      record.fields.push([code, value])
    }
  }
  if (record) yield record
}

function decimal(value, code) {
  const syntax = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/
  check(syntax.test(value), `invalid number in group ${code}`)
  const n = Number(value)
  check(Number.isFinite(n), `nonfinite group ${code}`)
  // A nonzero Z or thickness must not disappear through binary64 underflow.
  check(n !== 0 || !/[1-9]/.test(value.split(/[eE]/)[0]), `underflow in group ${code}`)
  return n
}

function radians(degrees,degreeMode) {
  const angle = auditRadians(degrees,degreeMode)
  check(Number.isFinite(angle), 'degree conversion overflow')
  return angle
}

function hex(value) {
  check(/^[0-9a-fA-F]+$/.test(value), 'invalid handle')
  return value.replace(/^0+/, '').toUpperCase() || '0'
}

function drawingProperty(type, code, value) {
  if (code === 67 || code === 410) {
    check(code === 67 ? /^[+-]?0+$/.test(value) : value.toUpperCase() === 'MODEL', 'paper space')
  } else if (code === 347 || code === 390) {
    hex(value)
  } else if ([60, 62, 370, 420, 440].includes(code)) {
    check(/^[+-]?\d+$/.test(value) && Number.isSafeInteger(Number(value)), 'invalid drawing property')
  } else if (code === 48) {
    decimal(value, code)
  } else {
    check([6, 8, 430].includes(code), `unsupported ${type} group ${code}`)
  }
}

function entity(type, fields, owners, degreeMode) {
  const codes = required.get(type)
  check(codes, 'unsupported entity')
  const seen = new Set(), numbers = new Map()
  let handle
  for (const [code, value] of fields) {
    check(value, `empty ${type} group ${code}`)
    // Modern SDK records have several subclass markers, including two
    // geometry subclasses on an ARC. They never start a new entity.
    if (code === 100) {
      check(value === 'AcDbEntity' || value === (type === 'LINE' ? 'AcDbLine' : 'AcDbCircle') ||
        (type === 'ARC' && value === 'AcDbArc'), 'unsupported subclass')
      continue
    }
    check(!seen.has(code), `duplicate ${type} group ${code}`)
    seen.add(code)
    if (code === 5) {
      handle = hex(value)
      check(handle !== '0', 'zero handle')
    } else if (code === 330) {
      owners.add(hex(value))
    } else if (plane.has(code) || (type === 'LINE' && code === 31)) {
      check(decimal(value, code) === (plane.get(code) ?? 0), `nonplanar ${type} group ${code}`)
    } else if (codes.includes(code)) {
      numbers.set(code, decimal(value, code))
    } else {
      drawingProperty(type, code, value)
    }
  }
  check(handle, 'missing handle')
  for (const code of codes) check(numbers.has(code), `missing ${type} group ${code}`)
  const x = numbers.get(10), y = numbers.get(20)
  if (type === 'LINE') return { handle, type, raw: [x, y, 0, numbers.get(11), numbers.get(21)] }
  const radius = numbers.get(40)
  check(radius > 0, 'invalid radius')
  const raw = { center: [x, y, 0], radius, clockwise: false }
  if (type === 'ARC') {
    raw.startAngleDegrees = numbers.get(50)
    raw.endAngleDegrees = numbers.get(51)
    raw.startAngle = radians(raw.startAngleDegrees, degreeMode)
    raw.endAngle = radians(raw.endAngleDegrees, degreeMode)
  }
  return { handle, type, raw }
}

export function readExchangeTags(text, {degreeMode} = {}) {
  const rows = [], handles = new Set()
  const owners = new Set(), paper = new Set()
  let section, found = false, eof = false
  for (const { name, fields } of records(text)) {
    check(!eof, 'record after EOF')
    if (name === 'SECTION') {
      check(!section && fields[0]?.[0] === 2, 'invalid SECTION boundary')
      section = fields[0][1]
      if (section === 'ENTITIES') {
        check(!found && fields.length === 1, 'duplicate or malformed ENTITIES')
        found = true
      } else {
        check(metadata.has(section), 'unsupported section')
      }
    } else if (name === 'ENDSEC') {
      check(section && !fields.length, 'invalid ENDSEC boundary')
      section = undefined
    } else if (name === 'EOF') {
      check(!section && !fields.length, 'invalid EOF boundary')
      eof = true
    } else {
      check(section, 'record outside section')
      // A 2018 owner can identify paper space even with groups 67 and 410
      // stripped. Resolve references after scanning, regardless of section order.
      if (section === 'TABLES' && name === 'BLOCK_RECORD' &&
          fields.some(([code, value]) => code === 2 && /^\*PAPER_SPACE\d*$/i.test(value))) {
        const id = fields.find(([code]) => code === 5)
        check(id, 'missing paper space block handle')
        paper.add(hex(id[1]))
      }
      if (section !== 'ENTITIES') continue
      const row = entity(name, fields, owners, degreeMode)
      check(!handles.has(row.handle), 'duplicate handle')
      handles.add(row.handle)
      rows.push(row)
    }
  }
  check(eof && rows.length, 'incomplete file or empty ENTITIES')
  for (const owner of owners) check(!paper.has(owner), 'paper space owner')
  // Canonical hex strings compare exactly even beyond Number.MAX_SAFE_INTEGER.
  return rows.sort(({ handle: a }, { handle: b }) =>
    a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))
}
