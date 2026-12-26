// Track D. Run from Node with Playwright Chromium or KJDRAW_CHROME_PATH.
import assert from 'node:assert/strict'
import { denseCombCases, checkDenseComb } from './algebraic-dense-comb.mjs'
import { checkDenseNetwork } from './algebraic-dense-network.mjs'
import { concurrentNetworkInput, checkConcurrentNetwork } from './algebraic-concurrent-network.mjs'
import { coaxialCircles, irrationalCircles, checkCoaxialNetwork } from './algebraic-coaxial-network.mjs'
import { pencilNetworkInput, checkPencilNetwork } from './algebraic-pencil-network.mjs'
import { tipsNetworkInput, checkTipsNetwork } from './algebraic-tips-network.mjs'
import { fanNetworkInput, checkFanNetwork } from './algebraic-fan-network.mjs'
import { largeNetworkInput, checkLargeNetwork } from './algebraic-large-network.mjs'
import {arcPairInput,checkArcPair,wheelNetworkInput,checkWheelNetwork} from './algebraic-wheel-network.mjs'
import {stripArcInput,checkStripArc} from './algebraic-arc-strip.mjs'
import {sectionNetworkInput,checkSectionNetwork} from './algebraic-section-network.mjs'
import {coaxialNetworkInput,checkCoaxialNetwork as checkLargeCoaxial} from './algebraic-large-coaxial-network.mjs'
import { scanNetworkInput, checkScanNetwork } from './algebraic-scan-network.mjs'
import { nestedCircles, checkNestedNetwork } from './algebraic-nested-network.mjs'
import { gridNetworkInput, checkGridNetwork } from './algebraic-grid-network.mjs'
import { denseCircleCase, denseCircleCases, denseCircleInput, checkDenseCircles } from './algebraic-dense-circles.mjs'
import { angleNetworkCases } from './algebraic-arc-cases.mjs'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { gzipSync } from 'node:zlib'
import { algebraicContacts } from './algebraic-contacts.mjs'
import { algebraicCircleCases, circleNetworkCases } from './algebraic-circle-cases.mjs'
import { algebraicNetworkCases } from './algebraic-network-cases.mjs'
import { closedNetworkCases, checkClosedNetwork } from './algebraic-closed-cases.mjs'
import { checkNetwork } from './algebraic-network-check.mjs'
import { algebraicSequenceCases } from './algebraic-sequence-cases.mjs'
import { algebraicRegionCases } from './algebraic-region-cases.mjs'
import { checkCells, checkRoots, checkRegionCells, checkSequenceCells } from './algebraic-graph-check.mjs'
import { chromium } from '@playwright/test'

// Expose only the public ESM dependency chain and WASM to a loopback browser.
const root = new URL('../../../packages/kjdraw-sdk/src/', import.meta.url)
const files = new Map()
for (const name of ['planar-contours.js', 'geometry/contour-wasm.js', 'geometry/disk-validation.js', 'geometry/planar-certificate.js', 'geometry/arc-certificate.js', 'geometry/algebraic-boundary.js', 'geometry/angular-cuts.js', 'geometry/angular-interval.js', 'geometry/arc-angle-units.js',
    'geometry/rounding.js', 'geometry/rounding-cells.js', 'geometry/rounding-topology.js', 'geometry/rounding-dxf.js', 'errors.js', 'utils.js', 'edit-policy.js', 'assets/kjcontour.wasm']) {
  files.set('/' + name, await readFile(new URL(name, root)))
}
const wasm = files.get('/assets/kjcontour.wasm')
const wasmSha256 = createHash('sha256').update(wasm).digest('hex')
const server = createServer((request, response) => {
  const file = files.get(request.url)
  if (!file && request.url !== '/') return response.writeHead(404).end()
  response.writeHead(200, {
    'Content-Type': !file ? 'text/html' : file === wasm ? 'application/wasm' : 'text/javascript',
    'Cache-Control': 'no-store',
  })
  response.end(file ?? '<!doctype html><title>Contour benchmark</title>')
})

async function measure() {
  // Observe the memory of the real cached SDK instance. The browser runs the
  // original WebAssembly.instantiate with the original bytes and imports.
  let memory, initialBytes, instantiateMs
  const instantiate = WebAssembly.instantiate
  WebAssembly.instantiate = async (...args) => {
    const start = performance.now()
    const result = await instantiate(...args)
    instantiateMs = performance.now() - start
    if (memory) throw Error('Multiple instances during cold start')
    memory = result.instance.exports.memory
    initialBytes = memory.buffer.byteLength
    return result
  }
  const circle = x => ({ closed: true, vertices: [
    { point: [x - 5, 0, 0], bulge: 1 }, { point: [x + 5, 0, 0], bulge: 1 },
  ] })
  const workloads = [
    { name: 'lens', input: { operation: 'intersection', contours: [circle(0), circle(6)], tolerance: 1e-7 },
      count: 1, area: 50 * Math.acos(0.6) - 24 },
    { name: '32-disks', input: { operation: 'offset', distance: 2,
      contours: Array.from({ length: 32 }, (_, i) => circle(i * 20)), tolerance: 1e-7 },
      count: 32, area: 32 * Math.PI * 49 },
  ]
  function check(result, test) {
    if (test.name === 'lens' && (result.receipt.validation?.status !== 'verified_checked' ||
        !(result.receipt.validation.maxObservedError <= test.input.tolerance))) {
      throw Error('Missing independent disk checks')
    }
    if (result.contours.length !== test.count || !Number.isFinite(result.area) || Math.abs(result.area - test.area) > 1e-7 ||
        result.contours.some(r => !r.closed || r.hole || !r.vertices.length || r.vertices.some(v => !v.bulge))) {
      throw Error('Invalid geometry for ' + test.name)
    }
  }
  const start = performance.now()
  const { computePlanarContours } = await import('/planar-contours.js')
  const imported = performance.now()
  const first = await computePlanarContours(workloads[0].input)
  const finished = performance.now()
  check(first, workloads[0])
  if (!(memory instanceof WebAssembly.Memory)) throw Error('Missing WASM instance')
  const cold = { importMs: imported - start, firstCallMs: finished - imported,
    totalMs: finished - start, instantiateMs, initialBytes, afterCallBytes: memory.buffer.byteLength }
  const warm = []
  for (const test of workloads) {
    for (let i = 0; i < 5; i++) check(await computePlanarContours(test.input), test)
    const times = [], batchSize = 10
    for (let sample = 0; sample < 30; sample++) {
      const results = []
      const before = performance.now()
      for (let j = 0; j < batchSize; j++) results.push(await computePlanarContours(test.input))
      times.push((performance.now() - before) / batchSize)
      for (const result of results) check(result, test)
    }
    const sorted = times.toSorted((a, b) => a - b)
    const percentile = p => sorted[Math.ceil(p * sorted.length) - 1]
    warm.push({ name: test.name, batchSize, samples: times.length,
      p50MsPerCall: percentile(0.5), p95MsPerCall: percentile(0.95), linearBytes: memory.buffer.byteLength })
  }
  WebAssembly.instantiate = instantiate
  // Linear memory grows in pages and cannot shrink within this instance.
  return { cold, warm, highWaterLinearBytes: memory.buffer.byteLength }
}

server.listen(0, '127.0.0.1')
await once(server, 'listening')
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.KJDRAW_CHROME_PATH || undefined })
  const trials = []
  for (let i = 0; i < 3; i++) {
    const page = await browser.newPage()
    await page.goto('http://127.0.0.1:' + server.address().port + '/')
    const trial = await page.evaluate(measure)
    assert.ok(trial.highWaterLinearBytes >= trial.cold.afterCallBytes && trial.cold.afterCallBytes >= trial.cold.initialBytes)
    trials.push(trial)
    await page.close()
  }
  // Separate context, outside the timed trials. Return the actual browser
  // serialization to Node for independent exact checks in both directions.
  const contacts = [...algebraicContacts()].filter(c => c.expected.collapsedPair)
  assert.equal(contacts.length, 60)
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:' + server.address().port + '/')
  const serialized = await page.evaluate(async requests => {
    const { computeAlgebraicBoolean } = await import('/planar-contours.js')
    const results = []
    for (const { operation, contours } of requests) {
      results.push(await computeAlgebraicBoolean({ operation, contours: contours.map(points => ({
        closed: true, vertices: points.map(([x, y, bulge]) => ({ point: [x, y, 0], bulge })),
      })) }))
    }
    return JSON.stringify(results)
  }, contacts.map(c => c.request))
  const graphs = JSON.parse(serialized)
  assert.equal(graphs.length, contacts.length)
  for (const [i, graph] of graphs.entries()) {
    checkCells(contacts[i].request, graph)
    checkRoots(graph, contacts[i].expected.witness)
  }
  const regions = [...algebraicRegionCases()].filter((_, i) => i % 19 === 0)
  const programs = [...algebraicSequenceCases()]
  const circles = [...algebraicCircleCases()]
  assert.equal(circles.length, 584)
  const fixtures = [...regions, ...programs, ...circles]
  const recovered = JSON.parse(await page.evaluate(async requests => {
    const { computeAlgebraicRegion, computeAlgebraicSequence } = await import('/planar-contours.js')
    const results = []
    for (const q of requests) {
      const compute = q.steps ? computeAlgebraicSequence : computeAlgebraicRegion
      results.push(await compute({ ...q, operands: q.operands.map(o => ({
        ...o, contours: o.contours.map(points => !Array.isArray(points) ? points : ({
          closed: true, vertices: points.map(([x, y, bulge]) => ({ point: [x, y, 0], bulge })),
        })),
      })) }))
    }
    return JSON.stringify(results)
  }, fixtures.map(f => f.request)))
  assert.equal(recovered.length, fixtures.length)
  for (const [i, graph] of recovered.entries()) {
    const { request, expected } = fixtures[i]
    const check = request.steps ? checkSequenceCells : checkRegionCells
    check(request, graph)
    const holes = graph.holes.filter(Boolean).length
    assert.deepEqual([graph.loops.length - holes, holes], expected)
  }
  const networks = [...algebraicNetworkCases(), ...circleNetworkCases(), ...angleNetworkCases()]
  // A supporting line through a twelfth-turn junction splits exactly
  // once. Its two neighboring binary64 angles land on opposite sides.
  for (const [degrees, expected] of [[29.999999999999996,[4,2,0]], [30,[4,3,0]], [30.000000000000004,[5,4,0]]]) {
    for (const x of [0, 9e8]) for (const clockwise of [false, true]) {
      const angle=degrees*Math.PI/180
      const arc={center:[x,0,0],radius:2,clockwise,
        ...(clockwise ? {startAngle:angle,startAngleDegrees:degrees,endAngle:0}
          : {startAngle:0,endAngle:angle,endAngleDegrees:degrees})}
      networks.push({raw:[arc,[x,1,0,x+2,1]],expected})
    }
  }
  assert.equal(networks.length, 222 + 70 + 284 + 12)
  const partitions = JSON.parse(await page.evaluate(async requests => {
    const { computeAlgebraicNetwork } = await import('/planar-contours.js')
    const results = []
    for (const raw of requests) {
      results.push(await computeAlgebraicNetwork(raw.map(s => Array.isArray(s) ? {
        start: [s[0], s[1], 0], end: [s[3], s[4], 0], bulge: s[2],
      } : s)))
    }
    return JSON.stringify(results)
  }, networks.map(f => f.raw)))
  assert.equal(partitions.length, networks.length)
  for (const [i, g] of partitions.entries()) {
    checkNetwork(networks[i].raw, g)
    assert.deepEqual([g.points.length, g.edges.length, g.faces.length - 1], networks[i].expected)
  }
  const closed=[...closedNetworkCases()]
  assert.equal(closed.length,256)
  const selections=JSON.parse(await page.evaluate(async requests=>{
    const {computeAlgebraicNetworkRegion}=await import('/planar-contours.js')
    const results=[]
    for (const request of requests) results.push(await computeAlgebraicNetworkRegion(request))
    return JSON.stringify(results)
  },closed.map(row=>row.request)))
  assert.equal(selections.length,closed.length)
  for (const [i,result] of selections.entries()) checkClosedNetwork(closed[i],result)
  // Transfer one dense arrangement at a time. Keep the independent
  // checker out of the page and out of the latency measurements.
  const combs=[...denseCombCases([54])]
  const denseCircles=[...denseCircleCases()]
  for (const row of combs) {
    const text=await page.evaluate(async ({operation,contours})=>{
      const {computeAlgebraicBoolean}=await import('/planar-contours.js')
      const input=contours.map(c=>({closed:true,vertices:c.map(([x,y,bulge])=>({point:[x,y,0],bulge}))}))
      return JSON.stringify(await computeAlgebraicBoolean({operation,contours:input}))
    },row.request)
    checkDenseComb(row,JSON.parse(text))
  }
  for (const row of denseCircles) {
    const text=await page.evaluate(async q=>{
      const {computeAlgebraicRegion}=await import('/planar-contours.js')
      return JSON.stringify(await computeAlgebraicRegion(q))
    },denseCircleInput(row))
    checkDenseCircles(row,JSON.parse(text))
  }
  assert.equal(combs.length,12)
  assert.equal(denseCircles.length,5)
  // Exercise both exact limits in the browser too. Validate each
  // returned partition separately before requesting the next one.
  async function networkGraph(raw) {
    return JSON.parse(await page.evaluate(async curves=>{
      const {computeAlgebraicNetwork}=await import('/planar-contours.js')
      return JSON.stringify(await computeAlgebraicNetwork(curves))
    },raw))
  }
  let networkScaleChecked=0
  for(const n of [91,256]){
    const request=denseCircleCase(n).request.operands[0].contours
    checkDenseNetwork(n,await networkGraph(request))
    networkScaleChecked++
  }
  for(const [n,options] of [[90,{holes:true}],[255,{rows:256,extra:1,rotate:true}]]){
    checkGridNetwork(n,await networkGraph(gridNetworkInput(n,options)),options)
    networkScaleChecked++
  }
  for(const kind of ['concentric','oblique','mixed']){
    const request=nestedCircles(354,kind)
    checkNestedNetwork(request,await networkGraph(request))
    networkScaleChecked++
  }
  for(const [n,options] of [[708,{cross:false}],[1024,{rotate:true,alternate:true}]]){
    checkFanNetwork(n,await networkGraph(fanNetworkInput(n,options)),options)
    networkScaleChecked++
  }
  for(const [n,options] of [[708,{}],[1024,{rational:true,cross:true,rotate:true,alternate:true}]]){
    checkConcurrentNetwork(n,await networkGraph(concurrentNetworkInput(n,options)),options)
    networkScaleChecked++
  }
  for(const irrational of [false,true]){
    const request=irrational?irrationalCircles(355):coaxialCircles(1024)
    checkCoaxialNetwork(request,await networkGraph(request),irrational)
    networkScaleChecked++
  }
  for(const options of [{cross:false},{rotate:true,major:true,both:true,alternate:true}]){
    const n=options.cross===false?708:4095
    checkPencilNetwork(n,await networkGraph(pencilNetworkInput(n,options)),options)
    networkScaleChecked++
  }
  for(const [n,options] of [
    [4096,{mode:'chain'}],[4096,{mode:'ulp',far:true}],
    [2048,{mode:'micro-gap',far:true}],[1024,{mode:'micro-overlap',duplicate:true}],
  ]){
    checkTipsNetwork(n,await networkGraph(tipsNetworkInput(n,options)),options)
    networkScaleChecked++
  }
  for(const [n,options] of [[2048,{mode:'caps'}],[4096,{mode:'wires'}],[157,{mode:'forest',rotate:true,far:true}]]){
    checkScanNetwork(n,await networkGraph(scanNetworkInput(n,options)),options)
    networkScaleChecked++
  }
  // Pass one JSON string, avoiding a second object graph in the
  // browser automation protocol. Only the SDK solve is timed. Check
  // the complete returned graph outside the browser after JSON export.
  const large=[]
  if(process.env.KJDRAW_LARGE_NETWORK==='1'){
    for (const [n,options,make,verify] of [
      [4000,{},largeNetworkInput,checkLargeNetwork],
      [4096,{rotate:true,far:true},largeNetworkInput,checkLargeNetwork],
      [32768,{far:true},coaxialNetworkInput,checkLargeCoaxial],
      [32768,{rotate:true,far:true},coaxialNetworkInput,checkLargeCoaxial],
      [4001,{},sectionNetworkInput,checkSectionNetwork],
      [4001,{mode:'pockets',groups:11,twist:true,far:true},sectionNetworkInput,checkSectionNetwork],
      [32768,{mode:'near',far:true},arcPairInput,checkArcPair],
      [16384,{duplicate:true,cover:true,semis:true,circle:true,diameter:true,secant:true,far:true},wheelNetworkInput,checkWheelNetwork],
      [65536,{far:true,tilt:'unique'},stripArcInput,checkStripArc],
    ]){
      const input=JSON.stringify(make(n,options))
      const {text,solveMs}=await page.evaluate(async input=>{
        const {computeAlgebraicNetwork}=await import('/planar-contours.js')
        const curves=JSON.parse(input)
        const start=performance.now()
        const graph=await computeAlgebraicNetwork(curves)
        const solveMs=performance.now()-start
        return {text:JSON.stringify(graph),solveMs}
      },input)
      const check=verify(n,JSON.parse(text),options)
      const hash=s=>createHash('sha256').update(s).digest('hex')
      large.push({n,options,check,solveMs,inputSha256:hash(input),graphSha256:hash(text)})
    }
  }
  await page.close()
  console.log(JSON.stringify({ track: 'D', large, largeChecked:large.length, closedNetworksChecked: closed.length, networkScaleChecked, denseChecked: combs.length+denseCircles.length, circleProgramsChecked: circles.length, networksChecked: networks.length, regionsChecked: regions.length, programsChecked: programs.length, algebraicCollapsedPairsChecked: graphs.length, browser: browser.version(), platform: process.platform, arch: process.arch,
    wasmSha256, wasmBytes: wasm.length, wasmGzipBytes: gzipSync(wasm, { level: 9 }).length, trials }, null, 2))
} finally {
  await browser?.close()
  server.close()
}
