// Public deterministic analytic counterexamples. No project drawings are read.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'

const pi = Math.PI
const tolerance = 1e-7
const disk = (x,y,r) => [[x-r,y,1],[x+r,y,1]]
const sq = n => n*n

// The cases below use binary fractions no smaller than 2^-32. Compare
// squared distances exactly, including equality. Keep area floating-point.
function relation(dx,dy,r) {
  const units = n => BigInt(n*2**32)
  const delta = sq(units(dx))+sq(units(dy))-sq(units(r))
  return delta < 0n ? -1 : delta > 0n ? 1 : 0
}

function segment(half) {
  if (half < 0.01) return half**3*(2/3-half**2*(2/15-half**2*4/315))
  return half-Math.cos(half)*Math.sin(half)
}

function diskTruth(R,r,dx,dy,operation) {
  const d = Math.hypot(dx,dy)
  const outer = relation(dx,dy,R+r), inner = relation(dx,dy,R-r)
  const a = pi*R*R, b = pi*r*r
  let shared = 0
  if (inner<=0) shared = Math.min(a,b)
  else if (outer<0) {
    const twice = Math.sqrt((R+r+d)*(R+r-d)*(d+(R-r))*(d-(R-r)))
    const delta = (R-r)*(R+r)
    const alpha = Math.atan2(twice,d*d+delta), beta = Math.atan2(twice,d*d-delta)
    shared = R*R*segment(alpha)+r*r*segment(beta)
  }
  if (operation==='union') return {area:a+b-shared,exteriors:outer>=0?2:1,holes:0}
  if (operation==='intersection') return {area:shared,exteriors:outer>=0?0:1,holes:0}
  const empty = inner<=0 && R<=r
  return {area:empty?0:a-shared,exteriors:empty?0:1,holes:!empty && inner<=0?1:0}
}

export function * diskCases() {
  let i = 0
  const seen = new Set()
  // Vary the diameter orientation independently of center displacement. These
  // 3-4-5 vectors and the vertical diameters stay binary-exact at both origins.
  const tilted = (x,y,r) => [[x-3*(r/5),y-4*(r/5),1],[x+3*(r/5),y+4*(r/5),1]]
  const upright = (x,y,r) => [[x,y-r,1],[x,y+r,1]]
  const horizontal = [[1,1],[5,5],[10,5],[5,10],[25,5],[5,5-2**-22],[1/8,1/16],[1024,1]]
  const rotated = [[5,5],[5,5-2**-22],[10,5],[5,10],[80,5],[5,80]]
  for (const [left,right,pairs,small] of [[disk,disk,horizontal,2**-22],[tilted,upright,rotated,2**-23]]) {
    for (const o of [0,99000000]) {
      for (const [R,r] of pairs) {
        for (const [mode,base] of [['close',0],['outer',R+r],['inner',Math.abs(R-r)]]) {
          for (const gap of [0,2**-14,2**-20,small,-(2**-14),-(2**-20),-small]) {
            const d = base+gap
            if (d<0) continue
            const placements = [[d,0],[0,d],left===disk?[d*3/4,d]:[-d/4,d]]
            if (Number.isInteger(base/5)) placements.push(left===disk?
              [base/5*3+gap,base/5*4]:[-base/5*4,base/5*3+gap])
            for (const [dx,dy] of placements) {
              const contours = [left(o,-o,R),right(o+dx,-o+dy,r)]
              const key = JSON.stringify(contours)
              if (seen.has(key)) continue
              seen.add(key)
              for (const operation of ['union','intersection','difference']) {
                yield {request:{id:'disk-'+(++i),operation,contours,tolerance},kind:'disk',mode,origin:o,
                  truth:diskTruth(R,r,dx,dy,operation),scale:R+r}
              }
            }
          }
        }
      }
    }
  }
}

const rect = (x,y,w,h) => [[x,y],[x+w,y],[x+w,y+h],[x,y+h]]

export function * offsetCases() {
  let i = 0
  for (const size of [2**-16,2**-12,1]) {
    const l = 2*size, d = size/4
    const rings = [rect(0,0,l,l),rect(l+d,0,l,l)]
    const contours = rings.map(loop=>loop.map(([x,y])=>[x,y,0]))
    const overlap = l*d+2*d*d*segment(pi/3)
    yield {request:{id:'merge-'+(++i),operation:'offset',contours,distance:d,tolerance:1e-9},
      kind:'merge',truth:{area:2*(l*l+4*l*d+pi*d*d)-overlap,exteriors:1,holes:0},scale:l}
  }
  for (const d of [1/4096,1/64,1,64]) {
    for (const delta of [2**-16,2**-20,2**-22,-(2**-16),-(2**-20),-(2**-22)]) {
      const L = 4*d, h = d+delta, g = 2*h
      function example(kind,loops,distance,area,exteriors,holes=0) {
        const contours = loops.map(loop=>loop.map(([x,y])=>[x,y,0]))
        return {request:{id:kind+'-'+(++i),operation:'offset',contours,distance,tolerance},
          kind,truth:{area,exteriors,holes},scale:L}
      }
      // Erode a near-collapsed strip.
      // The rotated one tests the same operation in several reference frames.
      for (const [c,s] of [[1,0],[.6,.8],[.28,.96]]) {
        for (const size of [3,5,100]) {
          const l = size*d, w = 2*d+delta
          const strip = rect(0,0,l,w).map(([x,y])=>[x*c-y*s,x*s+y*c])
          yield example('strip',[strip],-d,Math.max(0,delta)*(l-2*d),+(delta>0))
        }
      }
      const strips = [rect(0,0,L,2*d+delta),rect(0,L,L,L),rect(0,3*L,L,2*d-delta)]
      yield example('satellites',strips,-d,(L-2*d)*(L-2*d+Math.abs(delta)),2)

      // The overlap of adjacent rounded squares consists of a central
      // rectangle and two half lenses of radius d.
      for (const count of [2,5]) {
        const islands = Array.from({length:count},(_,j)=>rect(j*(L+g),0,L,L))
        const overlap = g>=2*d ? 0 : L*(2*d-g)+2*d*d*segment(Math.acos(h/d))
        yield example('islands',islands,d,count*(L*L+4*L*d+pi*d*d)-(count-1)*overlap,g<2*d?1:count)
      }
      // Two rectangular lobes and four quarter-circle shoulders. Integrate
      // each shoulder's height max(0,h-sqrt(d^2-x^2)) from 0 to d.
      const neck = [[0,-L],[L,-L],[L,-h],[2*L,-h],[2*L,-L],[3*L,-L],
        [3*L,L],[2*L,L],[2*L,h],[L,h],[L,L],[0,L]]
      const a = h<d ? Math.sqrt((d-h)*(d+h)) : 0
      const shoulder = h*(d-a)-pi*d*d/4+(a*h+d*d*Math.asin(a/d))/2
      const lobes = 2*(L-2*d)*(2*L-2*d)
      yield example('neck',[neck],-d,lobes+4*shoulder+2*L*Math.max(0,delta),h<d?2:1)

      // Shrinking a square frame splits it into four corners once the
      // side wall vanishes. Subtract a circular sector from each corner.
      const width = 2*L+2*g, k = g-d
      const frame = [rect(0,0,width,width),rect(g,g,2*L,2*L).reverse()]
      const area = k>=d ? sq(width-2*d)-sq(2*L)-8*L*d-pi*d*d
        : 4*(k*(k-Math.sqrt((d-k)*(d+k)))-d*d*(Math.asin(k/d)-pi/4))
      yield example('frame',frame,-d,area,k<d?4:1,k<d?0:1)
    }
  }
}

function field({operation,contours,distance}) {
  if (operation==='offset') {
    const edges = contours.flatMap(ring=>ring.map(([x,y],i)=>{
      const [u,v] = ring[(i+1)%ring.length]
      return [x,y,u-x,v-y]
    }))
    return (px,py)=>{
      let shortest = Infinity, inside = false
      for (const [x,y,dx,dy] of edges) {
        if ((y>py)!==(y+dy>py) && px<x+dx*(py-y)/dy) inside = !inside
        const t = Math.max(0,Math.min(1,((px-x)*dx+(py-y)*dy)/(dx*dx+dy*dy)))
        shortest = Math.min(shortest,Math.hypot(px-x-t*dx,py-y-t*dy))
      }
      return Math.abs((inside?-shortest:shortest)-distance)
    }
  }
  const [a,b] = contours.map(([[x,y],[u,v]])=>(px,py)=>
    Math.hypot(px-(x+u)/2,py-(y+v)/2)-Math.hypot(u-x,v-y)/2)
  return (x,y)=>Math.abs(operation==='union'?Math.min(a(x,y),b(x,y)):
    Math.max(a(x,y),operation==='difference'?-b(x,y):b(x,y)))
}

// Sample the returned segment in its chord frame. No backend arc helpers.
export function check(f,result) {
  if (result.error) return {status:'refused',reason:result.error}
  const {contours,area} = result
  assert.ok(Array.isArray(contours) && Number.isFinite(area),'Invalid adapter response')
  const {truth,request,scale} = f
  const problems = new Set()
  const holes = contours.filter(r=>r.hole).length
  if (contours.length-holes!==truth.exteriors || holes!==truth.holes) problems.add('topology')
  const areaError = Math.abs(area-truth.area)
  const areaBudget = 24*scale*request.tolerance
  if (areaError>areaBudget) problems.add('area')
  const probe = field(request)
  let maxResidual = 0, measured = 0
  for (const {vertices,hole} of contours) {
    if (vertices.length<2 || !vertices.every(v=>v.length===3 && v.every(Number.isFinite))) {
      problems.add('invalid')
      continue
    }
    const [x0,y0] = vertices[0]
    let signed = 0
    for (const [i,[x,y,b]] of vertices.entries()) {
      if (f.kind==='disk' && b===0) problems.add('arc-loss')
      const [u,v] = vertices[(i+1)%vertices.length]
      if (Math.hypot(u-x,v-y)<=request.tolerance) problems.add('collapsed-edge')
      const sweep = 4*Math.atan(b)
      signed += ((x-x0)*(v-y0)-(u-x0)*(y-y0))/2
      if (b!==0) {
        const radius = Math.hypot(u-x,v-y)/(2*Math.sin(sweep/2))
        signed += Math.sign(b)*sq(radius)*segment(Math.abs(sweep)/2)
      }
      for (let j=0;j<8;j++) {
        const phi = (j/8-1)*sweep/2
        const t = b===0 ? j/8 : Math.sin(j*sweep/16)/Math.sin(sweep/2)
        const px = x+t*((u-x)*Math.cos(phi)-(v-y)*Math.sin(phi))
        const py = y+t*((v-y)*Math.cos(phi)+(u-x)*Math.sin(phi))
        maxResidual = Math.max(maxResidual,probe(px,py))
      }
    }
    if (hole?signed>=0:signed<=0) problems.add('winding')
    measured += signed
  }
  if (!(Math.abs(measured-truth.area)<=areaBudget)) problems.add('integrated-area')
  if (!(maxResidual<=request.tolerance)) problems.add('boundary')
  const status = problems.size ? 'silent_wrong' : 'checked'
  return {status,problems:[...problems],maxResidual,areaError,area,exteriors:contours.length-holes,holes}
}

function execute(command,args,requests) {
  const input = requests.map(r=>JSON.stringify(r)).join('\n')+'\n'
  const result = spawnSync(command,args,{input,encoding:'utf8',timeout:120000,maxBuffer:96*1024*1024})
  if (result.error || result.status!==0) throw result.error??Error(result.stderr)
  const records = result.stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s))
  assert.equal(records.length,requests.length)
  return records
}

function summarize(rows) {
  const summary = {}
  for (const {kind,status} of rows) {
    const group = summary[kind] ??= {checked:0,refused:0,silent_wrong:0}
    group[status]++
  }
  return summary
}

async function run(name,root,fixtures) {
  const sdk = resolve(root,'packages/kjdraw-sdk/src')
  const wasmSha256 = createHash('sha256').update(readFileSync(resolve(sdk,'assets/kjcontour.wasm'))).digest('hex')
  const {runContourWasm} = await import(pathToFileURL(resolve(sdk,'geometry/contour-wasm.js')).href)
  const rows = []
  for (const f of fixtures) {
    const {id,...request} = f.request
    let result
    try { result = await runContourWasm(request) }
    catch (err) {
      if (!err.message.startsWith('Contour operation refused:')) throw err
      result = {error:err.message}
    }
    rows.push({id,kind:f.kind,...check(f,result)})
  }
  console.log(name,wasmSha256)
  const summary = summarize(rows)
  console.table(summary)
  return {name,wasmSha256,summary,rows}
}

async function main() {
  const disks = [...diskCases()], offsets = [...offsetCases()]
  const fixtures = [...disks,...offsets]
  const reports = []
  const root = fileURLToPath(new URL('../../../',import.meta.url))
  if (process.env.KJDRAW_BASELINE) reports.push(await run('baseline',process.env.KJDRAW_BASELINE,fixtures))
  const current = await run('current',root,fixtures)
  reports.push(current)
  const oracles = {}
  for (const [name,set,exe,args] of [
    ['cgal',disks,process.env.KJDRAW_CGAL,[]],
    ['geos',offsets,process.env.KJDRAW_GEOS_PYTHON,['-B',fileURLToPath(new URL('./stress-geos.py',import.meta.url))]],
  ]) {
    if (!exe) continue
    const rows = execute(exe,args,set.map(f=>f.request))
    const mismatches = [], bufferDifferences = []
    for (const [i,row] of rows.entries()) {
      const {request,truth,scale} = set[i]
      assert.equal(row.id,request.id)
      const matches = r => r.ok && r.exteriors===truth.exteriors && r.holes===truth.holes &&
        Math.abs(r.area-truth.area)<=24*scale*request.tolerance
      if (!matches(row)) mismatches.push(row.id)
      if (row.buffer && !matches(row.buffer)) bufferDifferences.push(row.id)
    }
    oracles[name] = {total:rows.length,mismatches}
    if (name==='geos') {
      Object.assign(oracles[name],{version:rows[0].geos,bufferDifferences})
      console.log('GEOS direct buffer differences',bufferDifferences.length)
    }
    console.log(name,rows.length,'oracle disagreements',mismatches.length)
  }
  const fixturesSha256 = createHash('sha256').update(fixtures.map(f=>JSON.stringify(f.request)).join('\n')+'\n').digest('hex')
  if (process.argv[2]) writeFileSync(process.argv[2],JSON.stringify({version:1,fixturesSha256,fixtures,reports,oracles},null,2)+'\n')
  if (current.rows.some(r=>r.status!=='checked') || Object.values(oracles).some(o=>o.mismatches.length)) process.exitCode=1
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) await main()
