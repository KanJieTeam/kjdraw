// Supplemental synthetic localization regression, separate from A–E scores.
// node scripts/benchmarks/planar/localization.mjs [new-report.json]
// Optional KJDRAW_BASELINE points to a trusted checkout containing the SDK.
// Replay one operation with --case rect-0-union. Units are mm and mm².
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {measuredArea} from './identities.mjs'

const seed=0xf01daa, tolerance=1e-7, areaTolerance=1e-8
const anchors=[0,99e6,9e8,-99e6,-9e8]

export function * localizationCases() {
  let state=seed
  const next=n=>Math.floor(((state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32)*n)
  for(let i=0;i<2000;i++) {
    // One coordinate carries a large translation. The other uses decimal
    // hundredths, which can lose bits when subtracting a bounding-box centre.
    const anchor=anchors[i%anchors.length]
    const sign=next(2)?1:-1, swap=next(2)
    const rect=(x,y,w,h)=>{
      const map=(u,v)=>swap?[sign*v,anchor+u,0]:[anchor+u,sign*v,0]
      const rows=[map(x,y),map(x+w,y),map(x+w,y+h),map(x,y+h)]
      if(sign*(swap?-1:1)<0) rows.reverse()
      const k=next(4)
      return rows.slice(k).concat(rows.slice(0,k))
    }
    const y=(next(180)-90)/100, h=12+next(8), w=20+next(8)
    const h2=4+next(3), w2=10+next(4), overlap=3+next(5)
    const a=rect(0,y,w,h), b=rect(w-overlap,2,w2,h2), c=rect(w+8,2,w2,h2)
    // B crosses exactly one side of A. Their intersection spans B's height.
    const common=overlap*h2
    for(const [operation,area] of [['union',w*h+w2*h2-common],['intersection',common],['difference',w*h-common]]) {
      yield {id:'rect-'+i+'-'+operation,anchor,request:{operation,tolerance,contours:[a,b]},area,exteriors:1}
    }
    // A and C are separated by 8 mm. Outward corners form quarter-circles,
    // while inward offsets leave sharp corners. Neither rectangle collapses.
    for(const distance of [.25,-.25]) {
      const area=w*h+w2*h2+2*distance*(w+h+w2+h2)+2*distance**2*(distance>0?Math.PI:4)
      yield {id:'rect-'+i+(distance>0?'-outset':'-inset'),anchor,
        request:{operation:'offset',distance,tolerance,contours:[a,c]},area,exteriors:2}
    }
  }
}

// The extrema of these rectangles, including the tangent vertices at all
// rounded joins, occur at output vertices. Each offset island must match
// a distinct expected box. The two islands are separated by at least 7.5 mm.
function bounds(vertices) {
  const xs=vertices.map(v=>v[0]), ys=vertices.map(v=>v[1])
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]
}

function expectedBounds({operation,contours,distance}) {
  const [a,b]=contours.map(bounds)
  if(operation==='offset') return [a,b].map(box=>box.map((x,i)=>i<2?x-distance:x+distance))
  if(operation==='difference') return [a] // The notch leaves both ends intact.
  return [a.map((x,i)=>(i<2)===(operation==='union') ? Math.min(x,b[i]) : Math.max(x,b[i]))]
}

export function checkLocalization({area,exteriors,request},result) {
  const wrong=reason=>({status:'silent_wrong',reason})
  if(!Number.isFinite(result?.area) || !Array.isArray(result.contours) ||
      result.contours.length!==exteriors || result.contours.some(c=>c?.hole!==false)) {
    return wrong('area or exterior/hole count')
  }
  const boxes=expectedBounds(request)
  let total=0, maxRingError=0, maxBoundsErrorMm=0
  for(const {vertices,area:reported} of result.contours) {
    if(!Array.isArray(vertices) || vertices.length<3 || !Number.isFinite(reported) ||
      !vertices.every(v=>Array.isArray(v) && v.length===3 && v.every(Number.isFinite))) {
      return wrong('invalid contour')
    }
    const actual=bounds(vertices)
    const errors=boxes.map(box=>Math.max(...box.map((v,i)=>Math.abs(v-actual[i]))))
    const best=Math.min(...errors)
    if(best>tolerance) return wrong('world-coordinate bounds')
    boxes.splice(errors.indexOf(best),1)
    maxBoundsErrorMm=Math.max(maxBoundsErrorMm,best)
    const rounded=request.distance>0
    if(vertices.some(v=>v[2]!==0)!==rounded) return wrong('arc preservation')
    const value=measuredArea(vertices.map(([x,y,bulge])=>({point:[x,y],bulge})))
    if(!(value>0)) return wrong('exterior winding or degenerate area')
    maxRingError=Math.max(maxRingError,Math.abs(value-reported))
    total+=value
  }
  const areaErrorMm2=Math.max(Math.abs(result.area-area),Math.abs(total-area),maxRingError)
  return areaErrorMm2<=areaTolerance ? {status:'verified_checked',areaErrorMm2,maxBoundsErrorMm} :
    {...wrong('analytic or integrated area'),areaErrorMm2}
}

async function run(engine,fixture) {
  let result
  try { result=await engine.run(fixture.request) }
  catch(error) {
    if(!error.message?.startsWith('Contour operation refused:')) throw error
    return {row:{status:'refused',reason:error.message}}
  }
  const row=checkLocalization(fixture,result)
  if(row.status==='silent_wrong') row.result=result
  return {row,result}
}

function counts() {
  return {n:0,checked:0,refused:0,wrong:0,maxAreaErrorMm2:null,maxBoundsErrorMm:null}
}

function record(stats,row) {
  stats.n++
  if(row.status==='verified_checked') stats.checked++
  else if(row.status==='refused') stats.refused++
  else stats.wrong++
  if(Number.isFinite(row.maxBoundsErrorMm)) {
    stats.maxBoundsErrorMm=Math.max(stats.maxBoundsErrorMm??0,row.maxBoundsErrorMm)
  }
  if(Number.isFinite(row.areaErrorMm2)) {
    stats.maxAreaErrorMm2=Math.max(stats.maxAreaErrorMm2??0,row.areaErrorMm2)
  }
}

const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
async function load(root) {
  const src=resolve(root,'packages/kjdraw-sdk/src')
  const module=resolve(src,'geometry/contour-wasm.js'), wasm=resolve(src,'assets/kjcontour.wasm')
  const wasmSha256=hash(wasm), adapterSha256=hash(module)
  const {runContourWasm}=await import(pathToFileURL(module).href)
  return {run:runContourWasm,wasmSha256,adapterSha256,summary:counts(),byOperation:{},
    assertUnchanged() {
      if(hash(wasm)!==wasmSha256 || hash(module)!==adapterSha256) throw Error('SDK changed during benchmark')
    }}
}

export async function benchmark({baseline,caseId}={}) {
  const current=await load(resolve(import.meta.dirname,'../../..'))
  const previous=baseline?await load(baseline):undefined
  const comparison=previous?{recoveredFromRefusal:0,recoveredFromLocalization:0,
    previouslyWrongNowChecked:0,identicalChecked:0,changedChecked:0,regressions:0}:undefined
  const rows=[], stream=createHash('sha256')
  for(const f of localizationCases()) {
    if(caseId && f.id!==caseId) continue
    stream.update(JSON.stringify(f.request)+'\n')
    const operation=f.request.operation
    const evaluate=async engine=>{
      const answer=await run(engine,f)
      record(engine.summary,answer.row)
      record(engine.byOperation[operation]??=counts(),answer.row)
      return answer
    }
    const next=await evaluate(current)
    const row={id:f.id,operation,anchor:f.anchor,...next.row}
    if(previous) {
      const old=await evaluate(previous)
      row.baseline=old.row
      if(row.status==='verified_checked') {
        if(old.row.status==='refused') {
          comparison.recoveredFromRefusal++
          if(/exact source localization/i.test(old.row.reason)) comparison.recoveredFromLocalization++
        } else if(old.row.status==='silent_wrong') comparison.previouslyWrongNowChecked++
        else {
          row.identical=isDeepStrictEqual(next.result,old.result)
          if(row.identical) comparison.identicalChecked++
          else comparison.changedChecked++
        }
      } else if(old.row.status==='verified_checked') comparison.regressions++
    }
    if(caseId || row.status!=='verified_checked' || row.baseline?.status==='silent_wrong') {
      row.request=f.request
      row.expected={area:f.area,exteriors:f.exteriors,holes:0}
    }
    rows.push(row)
  }
  if(!rows.length) throw Error('Unknown localization case')
  current.assertUnchanged()
  previous?.assertUnchanged()
  const describe=({wasmSha256,adapterSha256,summary,byOperation})=>({wasmSha256,adapterSha256,summary,byOperation})
  return {schema:'kjdraw.geometry.localization.v1',seed,units:'mm',tolerance,areaToleranceMm2:areaTolerance,
    node:process.version,fixturesSha256:stream.digest('hex'),caseId,
    checks:['analytic area','integrated areas','exterior and hole counts','winding','arc presence','world-coordinate bounds'],
    omitted:['exact symmetric difference','boundary coverage','general self-intersections'],
    ...describe(current),baseline:previous?describe(previous):undefined,comparison,rows}
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const args=process.argv.slice(2)
  const single=args[0]==='--case'
  if((single && !args[1]) || args.length>(single?3:1)) throw Error('Usage: node localization.mjs [--case ID] [report.json]')
  const file=args[single?2:0]
  const report=await benchmark({baseline:process.env.KJDRAW_BASELINE,caseId:single?args[1]:undefined})
  const output=JSON.stringify(report,null,2)+'\n'
  if(file) {
    writeFileSync(file,output,{flag:'wx'})
    console.log(report.summary,report.comparison??'')
  } else process.stdout.write(output)
  if(report.summary.checked!==report.summary.n) process.exitCode=1
}
