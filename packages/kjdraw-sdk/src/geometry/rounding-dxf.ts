import { KJValidationError } from '../errors.js'

// The general DXF importer can normalize away MINSERT counts, widths and
// very small rotations. Inspect standalone ASCII drawings before decoding.
// Constrain the supported geometry records, not the entire DXF grammar.
type Tag = readonly [number,string]
type RecordTags = { type: string; tags: Tag[] }

function invalid(): never {
  throw new KJValidationError('Expected standalone planar DXF with straight zero-width polylines and matching ownership')
}

function single(record: RecordTags,code: number) {
  const entries = record.tags.filter(t => t[0] === code)
  if (entries.length > 1) invalid()
  return entries[0]?.[1]
}

const zero = /^[+-]?(?:0+(?:\.0*)?|\.0+)(?:e[+-]?\d+)?$/i
const one = /^\+?0*1(?:\.0*)?(?:e[+-]?0+)?$/i
// Native multi-layout round trips may number paper spaces with an
// underscore. The model space still has one unnumbered block record.
const spaceName = /^\*(?:MODEL_SPACE|PAPER_SPACE(?:_?\d+)?)$/i
const drawingEntities = new Set([
  'LINE','ARC','CIRCLE','ELLIPSE','SPLINE','POINT','HATCH','POLYLINE','VERTEX','SEQEND',
  '3DFACE','SOLID','TRACE','RAY','XLINE','TEXT','MTEXT','DIMENSION','LEADER','IMAGE','WIPEOUT',
])
function fixed(record: RecordTags, codes: number[], expected: RegExp) {
  for (const code of codes) {
    const value = single(record,code)
    if (value !== undefined && !expected.test(value)) invalid()
  }
}

// Readers split entities at subclass markers. Counting a concatenated list
// of coordinates can otherwise certify vertices another reader never sees.
function subclassStart(record: RecordTags, base: string, derived: string) {
  const indices = record.tags.flatMap(([code],i) => code === 100 ? [i] : [])
  if (indices.length !== 2 || record.tags[indices[0]!]![1] !== base ||
      record.tags[indices[1]!]![1] !== derived) invalid()
  return indices[1]!
}

function subclasses(record: RecordTags, base: string, derived: string) {
  const start = subclassStart(record,base,derived)
  if (record.tags.slice(0,start).some(([code]) =>
    code === 2 || (code >= 10 && code <= 71 && code !== 62 && code !== 67) || code === 90)) invalid()
}

// The object owner precedes the first subclass. Reactor groups may also
// contain 330 references, and a LAYOUT has another 330 in AcDbLayout.
function objectOwner(record: RecordTags) {
  let group = false, owner: string | undefined
  for (const [code,value] of record.tags) {
    if (code === 100) break
    if (code === 102) {
      if (group ? value !== '}' : !value.startsWith('{')) invalid()
      group = !group
    } else if (!group && code === 330) {
      if (owner !== undefined) invalid()
      owner = value
    }
  }
  if (group) invalid()
  return owner
}

function dictionary(record: RecordTags) {
  if (record.type !== 'DICTIONARY' || single(record,100) !== 'AcDbDictionary') invalid()
  const start = record.tags.findIndex(([code]) => code === 100)
  const links = new Map<string,string>()
  for (let i=start+1; i<record.tags.length; i++) {
    const [code,key] = record.tags[i]!
    if (code === 350 || code === 360) invalid()
    if (code !== 3) continue
    const ref = record.tags[++i], name = key.toUpperCase()
    if (!ref || (ref[0] !== 350 && ref[0] !== 360) || !ref[1] || links.has(name)) invalid()
    links.set(name,ref[1])
  }
  return links
}

// A reader following ACAD_LAYOUT must reach the same model space as a
// reader following the entity owners. Verify both directions in this file,
// since a writer may renumber the handles on every round trip.
function checkLayouts(objects: RecordTags[], records: RecordTags[], model: string) {
  const layouts = objects.filter(r => r.type === 'LAYOUT')
  if (!layouts.length && !objects.some(r => r.type === 'DICTIONARY' &&
      r.tags.some(([code,key]) => code === 3 && key.toUpperCase() === 'ACAD_LAYOUT'))) return
  const root = objects[0]!
  const handle = dictionary(root).get('ACAD_LAYOUT')
  const map = objects.find(r => r.type === 'DICTIONARY' && single(r,5) === handle)
  if (!handle || !map || !single(root,5) || objectOwner(map) !== single(root,5)) invalid()
  const links = dictionary(map)
  if (links.size !== layouts.length || !links.has('MODEL')) invalid()
  const spaces = new Map<string,RecordTags>()
  for (const r of records) if (r.type === 'BLOCK_RECORD' && spaceName.test(single(r,2) ?? '')) {
    const id = single(r,5)
    if (!id) invalid()
    spaces.set(id,r)
  }
  for (const r of layouts) {
    if (objectOwner(r) !== handle) invalid()
    // Plot settings may have their own name in group 1. Readers using
    // the subclass index must see the same block as those using its name.
    const start = subclassStart(r,'AcDbPlotSettings','AcDbLayout')
    const part = {type:r.type,tags:r.tags.slice(start)}
    const name = single(part,1)?.toUpperCase(), id = single(part,330), layout = single(r,5)
    if (!name || !id || !layout ||
        links.get(name) !== layout || (name === 'MODEL') !== (id === model)) invalid()
    const space = spaces.get(id)
    if (!space || single(space,340) !== layout) invalid()
    links.delete(name)
  }
}

function drawingRecords(data: string, framed: boolean) {
  if (data.length > 4*1024*1024) invalid()
  const lines = data.trimEnd().split(/\r?\n/)
  if (lines.length%2 || lines.length > 100_000) invalid()
  const records: RecordTags[] = []
  const objects: RecordTags[] = []
  const sections = new Set<string>()
  const handles = new Set<string>()
  let section: string | undefined, ended = false
  let block: RecordTags | undefined
  let units = 0
  let record: RecordTags | undefined
  for (let i=0; i<lines.length; i+=2) {
    const raw = lines[i]!.trim(), text = lines[i+1]!, value = text.trim()
    if (ended || !/^\d+$/.test(raw) || text.includes('\r')) invalid()
    const code = Number(raw)
    if (!code) {
      if (text !== value.toUpperCase()) invalid()
      if (text === 'SECTION') {
        if (section) invalid()
        section = lines[i+3]
        if (Number(lines[i+2]) !== 2 || !section || section !== section.trim().toUpperCase() || sections.has(section)) invalid()
        sections.add(section)
      } else if (text === 'ENDSEC') {
        if (!section || block) invalid()
        section = undefined
      } else if (text === 'EOF') {
        if (section) invalid()
        ended = true
      } else {
        if (!section) invalid()
        if (drawingEntities.has(text)) invalid()
        if (section === 'ENTITIES' && text !== (framed ? 'INSERT' : 'LWPOLYLINE')) invalid()
        if (section === 'BLOCKS' && text !== 'BLOCK' && text !== 'ENDBLK' && !(framed && text === 'LWPOLYLINE')) invalid()
        if (text === 'BLOCK_RECORD' && section !== 'TABLES') invalid()
        if (text === 'LAYOUT' && section !== 'OBJECTS') invalid()
        if (text === 'INSERT' && (!framed || section !== 'ENTITIES')) invalid()
        if (text === 'LWPOLYLINE' && (framed ? !block || single(block,2)?.startsWith('*') : section !== 'ENTITIES')) invalid()
        if (text === 'ENDBLK') {
          if (!block) invalid()
          block = undefined
        }
      }
      record = {type: text,tags: []}
      if (section === 'OBJECTS' && text !== 'SECTION') objects.push(record)
      if (text === 'BLOCK') {
        if (block || section !== 'BLOCKS') invalid()
        block = record
      }
      if (['BLOCK','BLOCK_RECORD','INSERT','LWPOLYLINE'].includes(record.type)) records.push(record)
    } else {
      if (!section || !record) invalid()
      // Embedded data and XDATA end the primary record for independent
      // readers. Never use a later name, owner or layout reference as
      // evidence. A trailing sequence of extended tags remains valid.
      const last = record.tags.at(-1)?.[0]
      if (last !== undefined && (last === 101 || last >= 1000) && code < 1000 &&
          ['DICTIONARY','LAYOUT','BLOCK_RECORD','BLOCK'].includes(record.type)) invalid()
      // Handles are identifiers. Trimming a pointer can silently repair
      // a dangling layout reference that another reader fails to resolve.
      if (text !== value && [5,330,340,350,360].includes(code) &&
          ['DICTIONARY','LAYOUT','BLOCK_RECORD','BLOCK','INSERT','LWPOLYLINE'].includes(record.type)) invalid()
      if (code === 5 && section !== 'HEADER') {
        const handle = value.toUpperCase().replace(/^0+/, '')
        if (!/^[0-9A-F]+$/.test(handle) || handles.has(handle)) invalid()
        handles.add(handle)
      }
      if (code === 9 && value.toUpperCase() === '$INSUNITS') {
        if (text !== '$INSUNITS' || record?.type !== 'SECTION' || record.tags[0]?.[1] !== 'HEADER' ||
            Number(lines[i+2]) !== 70 || !/^\d+$/.test(lines[i+3]?.trim() ?? '') ||
            ![0,9].includes(Number(lines[i+4]))) invalid()
        units++
      }
      if ((code === 2 || code === 3 || code === 100) && text !== value &&
          (record?.type === 'BLOCK' || record?.type === 'BLOCK_RECORD' || record?.type === 'INSERT' || record?.type === 'LWPOLYLINE')) invalid()
      const name = (record.type === 'DICTIONARY' && code === 3) || (record.type === 'LAYOUT' && code === 1)
      record.tags.push([code,name ? text : value])
    }
  }
  if (!ended || units !== 1 || !sections.has('HEADER') || !sections.has('BLOCKS') || !sections.has('ENTITIES')) invalid()
  const models = records.filter(r => r.type === 'BLOCK_RECORD' && single(r,2)?.toUpperCase() === '*MODEL_SPACE')
  const names = new Set<string>()
  for (const r of records) {
    if (r.type !== 'BLOCK' && r.type !== 'BLOCK_RECORD') continue
    const name = single(r,2)?.toUpperCase()
    if (!name || names.has(r.type+':'+name)) invalid()
    names.add(r.type+':'+name)
  }
  if (models.length !== 1) invalid()
  const model = single(models[0]!,5)
  if (!model || !/^[0-9a-f]+$/i.test(model) || /^0+$/.test(model)) invalid()
  checkLayouts(objects,records,model)
  return {records,model}
}

export function checkWorldDXF(data: string) {
  const {records,model} = drawingRecords(data,false)
  for (const r of records) {
    if (r.type === 'BLOCK' || r.type === 'BLOCK_RECORD') {
      if (!spaceName.test(single(r,2) ?? '')) invalid()
    } else if (r.type === 'LWPOLYLINE') {
      fixed(r,[67],zero)
      if ((single(r,410) ?? 'Model').toUpperCase() !== 'MODEL') invalid()
    }
  }
  return checkEntities(records,model,64)
}

// The importer uppercases identifiers. Unicode uppercasing can turn
// different block names into one key (for example, sharp s into SS).
// Allow ordinary ASCII case changes and preserve every other character.
function frameName(r: RecordTags, code: number) {
  return single(r,code)?.replace(/[a-z]/g,c => c.toUpperCase())
}

export function checkFrameDXF(data: string) {
  const {records,model} = drawingRecords(data,true)
  const inserts = records.filter(r => r.type === 'INSERT')
  if (inserts.length !== 1) invalid()
  const insert = inserts[0]!, name = frameName(insert,2)
  if (!name || name.startsWith('*') || /^\$(?:MODEL_SPACE|PAPER_SPACE(?:_?\d+)?)$/.test(name.toUpperCase())) invalid()
  const named = records.filter(r => (r.type === 'BLOCK' || r.type === 'BLOCK_RECORD') && frameName(r,2) === name)
  const block = named.find(r => r.type === 'BLOCK'), entry = named.find(r => r.type === 'BLOCK_RECORD')
  if (!block || !entry || named.length !== 2) invalid()
  subclasses(entry,'AcDbSymbolTableRecord','AcDbBlockTableRecord')
  subclasses(block,'AcDbEntity','AcDbBlockBegin')
  if (single(block,10) === undefined || single(block,20) === undefined) invalid()
  // Handles can be renumbered on every write. Compare the references
  // within this file, never the literal handles of a previous drawing.
  const owner = single(entry,5)
  if (!owner || owner === model || single(block,330) !== owner || single(insert,330) !== model) invalid()
  // ezdxf emits the null layout handle when serializing an ordinary block.
  if ((single(insert,410) ?? 'Model').toUpperCase() !== 'MODEL' || (single(entry,340) ?? '0') !== '0') invalid()
  if (frameName(block,3) !== name || single(block,1)) invalid()
  fixed(entry,[70,281],zero) // native frame block inherits the drawing units
  fixed(entry,[280],one)
  fixed(block,[10,20,30,70],zero)
  fixed(insert,[30,44,45,50,66,67],zero)
  fixed(insert,[70,71],one)
  // Scale factors are decimal reals. Match KJD's exact identity check
  // for equivalent exponents without accepting a rounded unit scale.
  for (const code of [41,42,43]) {
    const value = single(insert,code)
    if (value !== undefined && (Number(value) !== 1 ||
        !/^\+?0*10*$/.test(value.split(/[Ee]/)[0]!.replace('.','')))) invalid()
  }
  return checkEntities(records,owner,128)
}

function checkEntities(records: RecordTags[], owner: string, maximum: number) {
  let entities = 0
  for (const r of records) {
    if (r.type !== 'INSERT' && r.type !== 'LWPOLYLINE') continue
    if (++entities > 65 || !single(r,5)) invalid()
    // Embedded objects, application groups and XDATA can end the entity
    // seen by an independent reader before the last coordinate pair.
    if (r.tags.some(([code]) => code === 101 || code === 102 || code >= 1000)) invalid()
    subclasses(r,'AcDbEntity',r.type === 'INSERT' ? 'AcDbBlockReference' : 'AcDbPolyline')
    fixed(r,[39,210,220],zero)
    fixed(r,[230],one)
    const count = r.tags.filter(t => t[0] === 10).length
    if (r.tags.filter(t => t[0] === 20).length !== count) invalid()
    if (r.type === 'INSERT') {
      if (count !== 1) invalid()
    } else {
      if (single(r,330) !== owner || count < 3 || count > maximum || single(r,90) !== String(count) || single(r,70) !== '1') invalid()
      // The standalone lightweight polyline has no following entities.
      fixed(r,[38,43,66],zero)
    }
    for (const [i,[code,value]] of r.tags.entries()) {
      if (code === 10 && r.tags[i+1]?.[0] !== 20) invalid()
      if ((code === 10 || code === 20) &&
          (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(Number(value)) ||
           (Number(value) === 0 && !zero.test(value)))) invalid()
      if (r.type === 'LWPOLYLINE' && [30,40,41,42].includes(code) && !zero.test(value)) invalid()
    }
  }
  return entities
}
