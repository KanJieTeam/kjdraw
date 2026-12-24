import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { readFile, mkdtemp, rm, writeFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyDrawingData, parseDrawingData, KJDocument, readPlate, createKJDrawSDK } from '../src/index.js'

const script = fileURLToPath(new URL('../bin/kjdraw.mjs', import.meta.url))
const example = name => fileURLToPath(new URL('../../../examples/engineering/' + name, import.meta.url))
const cli = (...params) => spawnSync(process.execPath, [script, ...params], { encoding: 'utf8', windowsHide: true })
const run = (...params) => {
  const result = cli(...params)
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}
function drawing() { return KJDocument.create({ units: 'millimeter' }) }

test('CSV, Excel paste and JSON accept quoted values and reject ambiguous input', async () => {
  const doc = drawing()
  const csv = '\uFEFFkind,x,y,label\r\npoint,1,2,"A, ""east"""\r\n'
  const rows = parseDrawingData(csv, 'csv')
  assert.equal(rows[0].label, 'A, "east"')
  assert.ok(Object.isFrozen(rows[0]))
  assert.equal(parseDrawingData('kind\tx\ty\r\npoint\t1\t2', 'tsv')[0].x, '1')
  await applyDrawingData(doc, rows)
  assert.equal(doc.listEntities({ type: 'TEXT' })[0].payload.text, 'A, "east"')
  for (const data of ['kind,x,x\npoint,1,2','kind,x\npoint,"1','kind\n"point"oops','kind,x\npoint','__proto__,kind\n1,point','kind\n']) {
    assert.throws(() => parseDrawingData(data, 'csv'))
  }
  for (const data of ['[]','{}','[null]','[{"kind":"constructor"}]','[{"kind":"circle","x":{}}]']) {
    assert.throws(() => parseDrawingData(data, 'json'))
  }
})

test('one transaction covers all recipes, custom handlers, abort and stale input', async () => {
  const doc = drawing()
  const line = { kind: 'line', x: 10, y: 20, x2: 20, y2: 40 }
  const circle = { kind: 'circle', x: 10, y: 20, radius: 2 }
  const fingerprint = doc.fingerprint()
  for (const bad of [{...line,x2:10,y2:20},{kind:'room',x:1e7,y:0,width:1e-20,height:500},{...circle,radius:-1},{...circle,x:'=A1'},{...line,extra:1},{kind:'eval'},{kind:'toString'}]) {
    await assert.rejects(applyDrawingData(doc,[line,bad]), /Row 2/)
    assert.equal(doc.fingerprint(), fingerprint)
  }
  await assert.rejects(applyDrawingData(doc,[line],{ recipes: { line() {} } }), /duplicate/)
  await assert.rejects(applyDrawingData(doc,[line],{ signal:AbortSignal.abort() }), /abort/i)
  await assert.rejects(applyDrawingData(doc,[line,{kind:'bad'}],{ recipes:{bad:async()=>{}} }), /synchronous/)
  const recipes = { marker(tx) { tx.createEntity('POINT', { position: [99,99] }) } }
  await applyDrawingData(doc, [line,circle,{kind:'marker'}], { recipes })
  assert.equal(doc.revision, 1)
  assert.equal(doc.listEntities().length, 3)
  await assert.rejects(applyDrawingData(doc,[line],{ expectedRevision:0 }))
  await doc.undo()
  assert.equal(doc.listEntities().length, 0)
  await doc.redo()
  assert.equal(doc.listEntities().length, 3)
})

test('parameter edits within one batch are all committed or all rolled back', async () => {
  const doc = drawing()
  const create = parseDrawingData(await readFile(example('plate.csv'),'utf8'),'csv')
  await assert.rejects(applyDrawingData(doc, Array(65).fill(create[0])), /64 plate/)
  assert.equal(doc.revision, 0)
  const edits = parseDrawingData(await readFile(example('revise.json'),'utf8'),'json')
  await assert.rejects(applyDrawingData(doc, [...create,...edits,{kind:'moveHole',id:'P1',hole:2,x:120,y:135}]))
  assert.equal(doc.revision, 0)
  assert.equal(readPlate(doc, 'P1'), null)
  assert.equal(await applyDrawingData(doc, [...create,...edits]), 4)
  assert.equal(doc.revision, 1)
  const plate = readPlate(doc, 'P1')
  assert.equal(plate.width, 1500)
  assert.equal(plate.holes[0].x, 120)
  assert.equal(plate.holes.filter(h => h.diameter === 32).length, 4)
})

test('headless batch produces a printable, independently reopenable bundle and protects existing paths', async t => {
  const dir = await mkdtemp(join(tmpdir(),'kjdraw-batch-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const a = join(dir,'a'), b = join(dir,'b'), plan = join(dir,'plan')
  const docA = join(a,'drawing.kjd'), docB = join(b,'drawing.kjd')
  assert.equal(run('batch',example('plate.csv'),a).dxfVerified,true)
  const original = await readFile(docA,'utf8')
  assert.notEqual(cli('batch',example('plate.csv'),a).status,0)
  assert.equal(run('batch',example('revise.json'),b,'--base',docA).rows,3)
  assert.equal(await readFile(docA,'utf8'),original)
  assert.ok(run('diff',docA,docB).modified.length)
  assert.ok(Array.isArray(run('audit',docB).issues))
  assert.equal(readPlate(KJDocument.open(await readFile(docB,'utf8')),'P1').width,1500)
  assert.match(await readFile(join(b,'drawing.svg'),'utf8'),/<svg/)
  assert.match(await readFile(join(b,'print.html'),'utf8'),/<svg/)
  assert.equal(run('batch',example('plan.csv'),plan).dxfVerified,true)
  const reopened = await createKJDrawSDK().readDocument(await readFile(join(plan,'drawing.dxf'),'utf8'),{format:'DXF'})
  assert.equal(reopened.listEntities({type:'POINT'})[0].payload.position[2],121.25)
  const report = JSON.parse(await readFile(join(plan,'report.json'),'utf8'))
  assert.equal(report.plot.projectedPointIds.length,2)
  assert.equal(report.plot.diagnostics.length,0)
  assert.equal((await readdir(plan)).length,5)
})

test('batch refuses protected and non-printable target layers before writing files', async t => {
  const dir = await mkdtemp(join(tmpdir(),'kjdraw-layer-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const base = join(dir,'source.kjd')
  for (const payload of [{locked:true}, {visible:false}, {frozen:true}, {plottable:false}]) {
    const doc = drawing()
    await doc.transact('protect layer', tx => tx.updateObject(tx._draft().tables.layers.currentId, { payload }))
    await writeFile(base, doc.serialize())
    const result = cli('batch',example('plan.csv'),join(dir,'out'),'--base',base)
    assert.notEqual(result.status,0)
    assert.match(result.stderr,/protected layer|non-printable/)
    assert.deepEqual(await readdir(dir),['source.kjd'])
  }
})

test('hidden distant geometry cannot shrink the printable area', async t => {
  const dir = await mkdtemp(join(tmpdir(),'kjdraw-window-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const base = join(dir,'source.kjd'), file = join(dir,'line.csv')
  const doc = drawing()
  await doc.transact('distant point', tx => {
    const layer = tx.upsertTableRecord('layers',{ name:'HIDDEN', payload:{ visible:false } })
    tx.createEntity('POINT',{ position:[500000,5000000], layerId:layer.id })
  })
  await writeFile(base,doc.serialize())
  await writeFile(file,'kind,x,y,x2,y2\nline,0,0,100,0')
  const plot = async (id,...args) => {
    const out = join(dir,id)
    run('batch',file,out,...args)
    const svg = await readFile(join(out,'drawing.svg'),'utf8')
    assert.match(svg, /<line x1="0" y1="0" x2="100" y2="0"/)
    return svg.match(/matrix\([^)]+\)/g)
  }
  const normal = await plot('normal')
  assert.ok(normal?.length)
  assert.deepEqual(await plot('far','--base',base),normal)
})

test('bounded XLSX reader resolves shared and inline strings and rejects formulas', async t => {
  const dir = await mkdtemp(join(tmpdir(),'kjdraw-xlsx-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const file = join(dir,'survey.xlsx')
  const python = process.env.KJDRAW_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
  const generate = (formula, hidden = false) => {
    const source = `from zipfile import ZipFile, ZIP_DEFLATED
import sys
ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
with ZipFile(sys.argv[1],"w",ZIP_DEFLATED) as z:
 z.writestr("xl/workbook.xml",f'<workbook xmlns="{ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Plan" r:id="rId2"/></sheets></workbook>')
 z.writestr("xl/_rels/workbook.xml.rels",'<Relationships><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>')
 z.writestr("xl/sharedStrings.xml",f'<sst xmlns="{ns}"><si><r><t>po</t></r><r><t>int</t></r><rPh sb="0" eb="1"><t>reading</t></rPh></si></sst>')
 z.writestr("xl/worksheets/sheet2.xml",f'<worksheet xmlns="{ns}">${hidden ? '<cols><col min="3" max="3" hidden="1"/></cols>' : ''}<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>kind</t><rPh sb="0" eb="1"><t>reading</t></rPh></is></c><c r="B1" t="inlineStr"><is><t>x</t></is></c><c r="C1" t="inlineStr"><is><t>y</t></is></c></row><row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2">${formula ? '<f>2+3</f>' : ''}<v>5</v></c><c r="C2"><v>7</v></c></row></sheetData></worksheet>')`
    const result = spawnSync(python,['-I','-c',source,file],{encoding:'utf8',windowsHide:true})
    assert.equal(result.status,0,result.stderr)
  }
  generate(false)
  const output = join(dir,'out')
  assert.equal(run('batch',file,output).entities,1)
  generate(false,true)
  assert.match(cli('batch',file,join(dir,'bad')).stderr,/unhide/)
  generate(true)
  assert.match(cli('batch',file,join(dir,'bad')).stderr,/formula/)
  await writeFile(file,'not a spreadsheet')
  assert.notEqual(cli('batch',file,join(dir,'bad')).status,0)
})
