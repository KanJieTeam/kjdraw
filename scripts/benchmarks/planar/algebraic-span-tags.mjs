// Independent reader for the default millimetre, model-space DXF 2018
// span export. Inspect the raw pairs before a CAD reader can discard a
// second bulge, normalize an extrusion or merge duplicate tags.
export function checkSpanTags(text, expected) {
  let offset = 0, lineNumber = 0
  const fail = reason => { throw new Error(`Span DXF line ${lineNumber}: ${reason}`) }
  if (typeof text !== 'string' || !Array.isArray(expected)) fail('invalid inputs')

  // Keep only the current record in memory. Blank values are significant.
  function line() {
    const end = text.indexOf('\n', offset)
    lineNumber++
    if (end < 0) fail('truncated tag')
    const raw = text.slice(offset, text[end - 1] === '\r' ? end - 1 : end)
    offset = end + 1
    if (/[^ -~]/.test(raw)) fail('invalid character')
    return raw
  }
  function tag(code, value) {
    if (line() !== String(code)) fail(`expected group ${code}`)
    const raw = line()
    if (value !== undefined && raw !== String(value)) fail(`unexpected group ${code} value`)
    return raw
  }
  function tags(...pairs) {
    for (let i = 0; i < pairs.length; i += 2) tag(pairs[i], pairs[i + 1])
  }
  const handles = new Set()
  function handle(code = 5) {
    const id = tag(code)
    if (!/^[1-9A-F][0-9A-F]*$/.test(id) || handles.has(id)) fail('invalid or duplicate handle')
    handles.add(id)
    return id
  }
  // Skip non-geometric style and layout properties only within a single
  // named record. A new group 0 always returns control to the grammar.
  function properties() {
    const values = new Map()
    while (!text.startsWith('0\r\n', offset) && !text.startsWith('0\n', offset)) {
      const code = line()
      if (!/^[1-9]\d{0,3}$/.test(code) || code === '5' || code === '105') fail('invalid property')
      const value = line()
      const list = values.get(code) ?? []
      list.push(value)
      values.set(code, list)
    }
    return (code, ...wanted) => {
      const actual = values.get(String(code)) ?? []
      if (actual.length !== wanted.length || actual.some((v, i) => v !== String(wanted[i]))) {
        fail(`invalid property ${code}`)
      }
    }
  }

  tags(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1032', 9, '$DWGCODEPAGE', 3, 'UTF-8',
    9, '$HANDSEED')
  handle()
  tags(9, '$LTSCALE', 40, 1, 9, '$PDMODE', 70, 0, 9, '$PDSIZE', 40, 0,
    9, '$TEXTSTYLE', 7, 'STANDARD', 9, '$INSUNITS', 70, 4, 9, '$MEASUREMENT', 70, 1, 0, 'ENDSEC')
  tags(0, 'SECTION', 2, 'TABLES')
  const spaces = []
  for (const [type, count] of [['LTYPE', 1], ['STYLE', 1], ['DIMSTYLE', 1], ['UCS', 0],
    ['VIEW', 0], ['LAYER', 1], ['BLOCK_RECORD', 2]]) {
    tags(0, 'TABLE', 2, type)
    const table = handle()
    tags(330, 0, 100, 'AcDbSymbolTable', 70, count)
    if (type === 'DIMSTYLE') tag(100, 'AcDbDimStyleTable')
    for (let i = 0; i < count; i++) {
      tag(0, type)
      const id = handle(type === 'DIMSTYLE' ? 105 : 5)
      tag(330, table)
      if (type === 'BLOCK_RECORD') {
        const name = i ? '*PAPER_SPACE' : '*MODEL_SPACE'
        tags(100, 'AcDbSymbolTableRecord', 100, 'AcDbBlockTableRecord', 2, name, 70, 0, 280, 1, 281, 0)
        spaces.push({ name, id, layout: tag(340) })
      } else {
        const check = properties()
        if (type === 'LAYER') {
          check(2, 0)
          check(70, 0)
          check(62, 7)
          check(6, 'CONTINUOUS')
          check(290, 1)
          check(370, -1)
        }
      }
    }
    tag(0, 'ENDTAB')
  }
  tags(0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS')
  for (const { name, id } of spaces) {
    tag(0, 'BLOCK')
    handle()
    tags(330, id, 100, 'AcDbEntity', 8, 0, 100, 'AcDbBlockBegin', 2, name,
      70, 0, 10, 0, 20, 0, 30, 0, 3, name, 1, '', 0, 'ENDBLK')
    handle()
    tags(330, id, 100, 'AcDbEntity', 8, 0, 100, 'AcDbBlockEnd')
  }
  tags(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES')
  for (const row of expected) {
    if (!Array.isArray(row) || row.length !== 5) fail('invalid expected span')
    for (const value of row) if (!Number.isFinite(value)) fail('non-finite expected span')
    const [x, y, bulge, u, v] = row
    tag(0, 'LWPOLYLINE')
    handle()
    tags(330, spaces[0].id, 100, 'AcDbEntity', 8, 0, 100, 'AcDbPolyline', 90, 2, 70, 0, 38, 0)
    // The writer uses the shortest round-tripping decimal. Matching this
    // representation also rejects malformed numbers and underflow to zero.
    tags(10, x, 20, y)
    if (bulge !== 0) tag(42, bulge)
    tags(10, u, 20, v)
  }
  tags(0, 'ENDSEC', 0, 'SECTION', 2, 'OBJECTS')
  tag(0, 'DICTIONARY')
  const root = handle()
  tags(330, 0, 100, 'AcDbDictionary', 281, 1, 3, 'ACAD_LAYOUT')
  const layouts = tag(350)
  tag(0, 'DICTIONARY')
  if (handle() !== layouts) fail('layout dictionary mismatch')
  tags(330, root, 100, 'AcDbDictionary', 280, 1, 281, 1,
    3, 'Model', 350, spaces[0].layout, 3, 'Layout1', 350, spaces[1].layout)
  for (const [i, space] of spaces.entries()) {
    tag(0, 'LAYOUT')
    if (handle() !== space.layout) fail('layout handle mismatch')
    const check = properties()
    check(1, i ? 'Layout1' : 'Model')
    check(71, i)
    check(330, layouts, layouts, space.id)
  }
  tags(0, 'ENDSEC', 0, 'EOF')
  if (offset !== text.length) fail('trailing data')
  return true
}
