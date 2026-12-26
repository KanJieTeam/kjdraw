import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computeAlgebraicBoolean, createKJDrawSDK,
  exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const sdk = createKJDrawSDK(), units = 'meter'
const schema = 'kjdraw.planar-local-contours.v1'
const shift = 5e8, tolerance = 1e-7
const unit = 1n << 50n
const ticks = x => BigInt(x * 2**50)
const ring = row => ({closed:true, vertices:row.map(([x,y]) => ({point:[x,y,0],bulge:0}))})

function sample(n,p) {
  const h = 2**-p, last = 8*(n-1)
  const a = [[-5,-2],[last+5,-2],[last+5,4-h],[last+4,4-h]]
  for (let i=n-1; i>=0; i--) a.push([8*i,-h],[8*i-4,4-h])
  a.push([-5,4-h])
  const b = [[-7,0],[last+6,0],[last+6,3],[-7,3]]
  const request = offset => ({
    operation:'intersection', tolerance,
    contours:[a,b].map(row => ring(row.map(([x,y]) => [offset+x,y]))),
  })
  return {input:request(shift), local:request(-last/2), center:last/2}
}

// At height y the notch around 8*i removes the interval 8*i ± (y+h).
// Use integer ticks before adding a center to avoid losing h at large x.
function cells(n,h) {
  return Array.from({length:n+1},(_,i) => {
    const left = ticks(8*(i-1)), right = ticks(8*i)
    const l = y => i === 0 ? -5n*unit : left+y+h
    const r = y => i === n ? left+5n*unit : right-y-h
    const top = 3n*unit
    return [[l(0n),0n],[r(0n),0n],[r(top),top],[l(top),top]]
  })
}

const cycles = rows => rows.map(row => row.map((_,i) =>
  row.slice(i).concat(row.slice(0,i)).join('|')).sort()[0]).sort()

function checkWorld({origin,localContours},expected) {
  const dx = ticks(origin[0])-ticks(shift), dy = ticks(origin[1])
  assert.equal(origin[2],0)
  const rows = localContours.map(({closed,hole,vertices}) => {
    assert.equal(closed,true)
    assert.equal(hole ?? false,false)
    return vertices.map(({point:[x,y,z],bulge}) => {
      assert.equal(z,0)
      assert.equal(bulge,0)
      return [dx+ticks(x),dy+ticks(y)]
    })
  })
  assert.deepEqual(cycles(rows),cycles(expected))
}

async function fromJSON({origin,localContours}) {
  const doc = sdk.createDocument({units})
  await doc.transact('Reopen local notch contours',tx => {
    const block = tx.upsertTableRecord('blockRecords',{
      name:'LOCAL_CONTOURS',payload:{basePoint:[0,0,0],entityIds:[]},
    })
    for (const {closed,vertices} of localContours)
      tx.createEntity('LWPOLYLINE',{closed,vertices},{ownerId:block.id})
    tx.createEntity('INSERT',{blockRecordId:block.id,position:origin,scale:[1,1,1],rotation:0})
  })
  return doc
}

// Feed each conversion only the previous file, including after a JSON hop.
async function chain(input,data,route,origin,expected,damaged=false) {
  for (const [i,format] of route.entries()) {
    const decoded = await readPlanarContourFrame(data,format,units)
    assert.deepEqual(decoded.origin,origin)
    checkWorld(decoded,expected)
    const proof = await verifyPlanarContourFrameFile(input,data,format,units)
    if (damaged) assert.deepEqual(proof,{status:'refused',reason:'frame-mismatch'},format)
    else {
      assert.equal(proof.status,'verified_checked',proof.reason ?? format)
      assert.equal(proof.tolerance,tolerance)
      assert.equal(proof.cumulativeDistanceUpper,0)
      assert.equal(proof.symmetricDifferenceUpper,0)
    }
    const next = route[i+1]
    if (!next) return decoded
    if (next === 'JSON') data = JSON.stringify({schema,units,...decoded})
    else {
      const doc = format === 'JSON' ? await fromJSON(decoded) : await sdk.readDocument(data,{format})
      data = await sdk.writeDocument(doc,next === 'DXF' ? {format:next,version:'2018'} : {format:next})
    }
  }
}

for (const [n,p] of [[2,50],[4,48]]) {
  const {input,local,center} = sample(n,p)
  const expected = cells(n,unit >> BigInt(p))
  const label = `${n} notches at h=2^-${p}`

  test(`${label} have an exact local witness for every directed world cut`, async () => {
    const graph = await computeAlgebraicBoolean(input)
    const edges = graph.loops.map(loop => loop.map(e => {
      const point = graph.points[graph.edges[e].from]
      return [point.x,point.y].map((v,i) => {
        const num = BigInt(v) << BigInt(50+graph.exponent)
        assert.equal(num%BigInt(point.w),0n)
        return num/BigInt(point.w)-(i === 0 ? ticks(shift) : 0n)
      })
    }))
    assert.deepEqual(cycles(edges),cycles(expected))
    const witness = expected.map(row => ring(row.map(([x,y]) =>
      [Number(x-ticks(center))/Number(unit),Number(y)/Number(unit)])))
    checkWorld({origin:[shift+center,0,0],localContours:witness},expected)
    assert.equal(certifyPlanarBoolean(local,witness).status,'verified_exact')
  })

  test(`${label} survive mixed files and reject a flattened translation`, async () => {
    const file = await exportPlanarContourFrame(input,'KJD',units)
    assert.equal(file.status,'verified_checked',file.reason)
    const route = ['KJD','DXF','JSON','KJD','JSON','DXF','KJD']
    const decoded = await chain(input,file.data,route,file.frame.origin,expected)
    const {origin,localContours} = structuredClone(decoded)
    // Flattening collapses each pair of bottom cuts into one shared point.
    for (const {vertices} of localContours) for (const {point} of vertices)
      point[0] = (origin[0]+point[0])-origin[0]
    const edited = JSON.stringify({schema,units,origin,localContours})
    await chain(input,edited,['JSON','DXF','KJD','JSON'],origin,cells(n,0n),true)
  })
}
