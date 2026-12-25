// Track E. All inputs are synthetic. Never call a comparison engine to
// manufacture an expected output. Lengths in mm, areas in square mm.
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {computePlanarContours,createKJDrawSDK} from '../../../packages/kjdraw-sdk/src/index.js'

const seed = 0x4b4a4501
const tolerance = 1e-7
const pi = Math.PI
const directions = Array.from({length:24},(_,i)=>[Math.cos(i*pi/12),Math.sin(i*pi/12)])

function fixtures() {
  let state = seed
  const next = () => (state = (Math.imul(state,1664525)+1013904223)>>>0)
  const steps = Array.from({length:12},()=>1+next()%8)
  const cases = []
  for (const origin of [0,99000000]) for (const r of [1/16,2,16]) {
    for (const shape of ['box','half-disk','lens']) {
      for (const path of ['algebra','exclusion','chain']) {
        cases.push({id:[shape,origin,r,path].join('-'),origin,r,shape,path,steps})
      }
    }
    cases.push({id:['box',origin,r,'opening'].join('-'),origin,r,shape:'box',path:'opening'})
  }
  return cases
}

function model({origin,r,shape}) {
  const make = rows => ({closed:true,vertices:rows.map(([x,y,bulge=0])=>
    ({point:[origin+x*r,-origin+y*r,0],bulge}))})
  const rectangle = (x,y,u,v) => make([[x,y],[u,y],[u,v],[x,v]])
  const disk = x => make([[x-1,0,1],[x+1,0,1]])
  const a = shape==='box'?rectangle(-1,-1,1,1):disk(0)
  const b = shape==='lens'?disk(1):rectangle(0,-2,3,2)
  const areaA = (shape==='box'?4:pi)*r*r
  const areaB = (shape==='lens'?pi:12)*r*r
  const shared = shape==='lens'?(2*pi/3-Math.sqrt(3)/2)*r*r:areaA/2
  const perimeter = (shape==='box'?6:shape==='lens'?4*pi/3:pi+2)*r
  // Closed-form support of each convex intersection. The lens has two
  // circular sides meeting at (r/2, ±sqrt(3)*r/2).
  function support(x,y) {
    if (shape==='box') return (Math.max(x,0)+Math.abs(y))*r
    if (shape==='half-disk') return (x>=0?1:Math.abs(y))*r
    return (x>=.5?1:x<=-.5?1+x:x/2+Math.sqrt(.75)*Math.abs(y))*r
  }
  return {a,b,areaA,areaB,shared,perimeter,support}
}

// The largest projection on a circular segment occurs at an endpoint
// or where its outward radius points in the requested direction.
export function projection(vertices,origin,x,y) {
  let best = -Infinity
  for (const [i,{point:[a,b],bulge:k}] of vertices.entries()) {
    const start = (a-origin)*x+(b+origin)*y
    best = Math.max(best,start)
    if (!k) continue
    const [u,v] = vertices[(i+1)%vertices.length].point
    const dx = u-a, dy = v-b, f = (1/k-k)/4
    const cx = dx/2-dy*f, cy = dy/2+dx*f
    const angle = Math.atan2(Math.sign(k)*(cy*x-cx*y),-cx*x-cy*y)
    if ((angle<0?angle+2*pi:angle)<=4*Math.atan(Math.abs(k))) {
      best = Math.max(best,start+cx*x+cy*y+Math.hypot(cx,cy))
    }
  }
  return best
}

// Reintegrate emitted vertices so a stale area receipt cannot pass the
// analytic check. Chord cross-products use a local ring origin.
export function measuredArea(vertices) {
  const [ox,oy] = vertices[0].point
  let area = 0
  for (const [i,{point:[x,y],bulge:k}] of vertices.entries()) {
    const [u,v] = vertices[(i+1)%vertices.length].point
    area += ((x-ox)*(v-oy)-(y-oy)*(u-ox))/2
    if (k) {
      const sweep = 4*Math.atan(k)
      const radius = Math.hypot(u-x,v-y)*(1+k*k)/(4*Math.abs(k))
      area += radius*radius*(sweep-Math.sin(sweep))/2
    }
  }
  return area
}

class Mismatch extends Error {}

async function evaluate(f) {
  const {id,path,shape,r,origin,steps} = f
  const {a,b,areaA,areaB,shared,perimeter,support} = model(f)
  const row = {id,path,shape,origin,r,steps,status:'verified_checked',stage:'start',
    operations:0,checksPassed:[],maxAreaErrorMm2:0,maxLengthErrorMm:0}
  function check(name,ok) {
    if (!ok) throw new Mismatch(name)
    row.checksPassed.push(name)
  }
  function near(name,actual,expected,depth=1,area=false) {
    const error = Math.abs(actual-expected)
    const limit = tolerance*depth*(area?24*r:1)
    const metric = area?'maxAreaErrorMm2':'maxLengthErrorMm'
    row[metric] = Math.max(row[metric],error)
    if (!Number.isFinite(error) || error>limit) {
      row.mismatch = {actual,expected,error,limit,unit:area?'mm2':'mm'}
      throw new Mismatch(name)
    }
    row.checksPassed.push(name)
  }
  function checkSupport(vertices,expected,depth=1) {
    const errors = directions.map(([x,y])=>Math.abs(projection(vertices,origin,x,y)-expected(x,y)))
    near(row.stage+' boundary',Math.max(...errors),0,depth)
  }
  async function operation(stage,op,inputs,expected,depth=1,distance) {
    row.stage = stage
    row.operations++
    const contours = inputs.map(({vertices})=>({closed:true,vertices}))
    const result = await computePlanarContours({operation:op,contours,tolerance,
      ...(distance===undefined?{}:{distance})})
    if (expected===0) {
      check(stage+' empty',result.area===0 && result.contours.length===0)
      return
    }
    near(stage+' area',result.area,expected,depth,true)
    const ring = result.contours[0]
    check(stage+' single exterior',result.contours.length===1 && !ring.hole && ring.closed)
    near(stage+' integrated area',measuredArea(ring.vertices),expected,depth,true)
    return ring
  }
  async function rotate(ring,angleDegrees) {
    row.stage = 'rotate '+angleDegrees
    const sdk = createKJDrawSDK()
    const document = sdk.createDocument({units:'millimeter'})
    await document.transact('Import intermediate ring',tx=>tx.createEntity('LWPOLYLINE',
      {closed:true,vertices:ring.vertices},{id:'part'}))
    row.operations++
    await sdk.executeCommand('ROTATE',{ids:['part'],center:[origin,-origin,0],angleDegrees},{document})
    const payload = document.getObject('part').payload
    check(row.stage+' native arcs',payload.closed && payload.vertices.length===ring.vertices.length &&
      payload.vertices.every((v,i)=>(v.bulge??0)===(ring.vertices[i].bulge??0)))
    return {vertices:payload.vertices.map(({point,bulge})=>({point,bulge:bulge??0}))}
  }
  try {
    if (path==='algebra') {
      const same = await operation('union AA','union',[a,a],areaA)
      checkSupport(same.vertices,(x,y)=>shape==='box'?r*(Math.abs(x)+Math.abs(y)):r)
      await operation('subtract AA','difference',[a,a],0)
      const u = await operation('union AB','union',[a,b],areaA+areaB-shared)
      checkSupport(u.vertices,(x,y)=>{
        const left = shape==='box'?Math.abs(x)+Math.abs(y):1
        const right = shape==='lens'?1+x:3*Math.max(0,x)+2*Math.abs(y)
        return r*Math.max(left,right)
      })
      const v = await operation('union BA','union',[b,a],areaA+areaB-shared)
      checkSupport(v.vertices,(x,y)=>projection(u.vertices,origin,x,y),2)
      const i = await operation('intersect AB','intersection',[a,b],shared)
      checkSupport(i.vertices,support)
      const j = await operation('intersect BA','intersection',[b,a],shared)
      checkSupport(j.vertices,(x,y)=>projection(i.vertices,origin,x,y),2)
      near('inclusion-exclusion',u.area+i.area,areaA+areaB,2,true)
      const unit = model({...f,origin:0,r:1})
      const normalized = await operation('intersect unit','intersection',[unit.a,unit.b],unit.shared,1/r)
      near('scaled area',i.area,normalized.area*r*r,1+r,true)
      checkSupport(i.vertices,(x,y)=>r*projection(normalized.vertices,0,x,y),1+r)
    } else if (path==='exclusion') {
      const difference = await operation('subtract AB','difference',[a,b],areaA-shared)
      checkSupport(difference.vertices,(x,y)=>{
        if (shape==='box') return r*(Math.max(0,-x)+Math.abs(y))
        if (shape==='half-disk') return r*(x<=0?1:Math.abs(y))
        return r*(x<=.5?1:.5*x+Math.sqrt(.75)*Math.abs(y))
      })
      await operation('reintersect B','intersection',[difference,b],0)
    } else if (path==='opening') {
      // A square eroded then dilated loses its four sharp corners.
      const d = r/4
      const eroded = await operation('erode','offset',[a],4*(r-d)**2,1,-d)
      const opened = await operation('dilate','offset',[eroded],areaA-(4-pi)*d*d,2,d)
      check('opening loses area',opened.area<areaA)
      checkSupport(opened.vertices,(x,y)=>(r-d)*(Math.abs(x)+Math.abs(y))+d,2)
      await operation('complete erosion','offset',[opened],0,3,-2*r)
    } else {
      // Steiner's formula applies to these convex intersections. Every
      // operation consumes the previous output, including both rotations.
      let ring = await operation('start intersection','intersection',[a,b],shared)
      let depth = 1, distance = 0, rotated = false
      const expected = (x,y) => (rotated?support(y,-x):support(x,y))+distance
      for (const [i,step] of steps.entries()) {
        if (i===3 || i===9) {
          ring = await rotate(ring,rotated?-90:90)
          rotated = !rotated
          checkSupport(ring.vertices,expected,++depth)
        }
        const increment = step*r/128
        distance += increment
        ring = await operation('offset '+(i+1),'offset',[ring],
          shared+perimeter*distance+pi*distance**2,++depth,increment)
        check(row.stage+' retains arcs',ring.vertices.some(v=>v.bulge))
        checkSupport(ring.vertices,expected,depth)
      }
    }
  } catch (error) {
    row.reason = error.message
    if (error instanceof Mismatch) row.status = 'silent_wrong'
    else if (error.message.startsWith('Contour operation refused:')) {
      row.status = 'refused'
      row.diagnostic = error.details
    } else row.status = 'error'
  }
  return row
}

export async function runIdentities(caseId) {
  const selected = fixtures().filter(f=>caseId===undefined || f.id===caseId)
  if (!selected.length) throw Error('Unknown Track E identity case '+caseId)
  const rows = []
  for (const f of selected) rows.push(await evaluate(f))
  const count = status => rows.filter(r=>r.status===status).length
  const summary = {cases:rows.length,checked:count('verified_checked'),refused:count('refused'),
    failed:count('silent_wrong'),errors:count('error'),operations:rows.reduce((n,r)=>n+r.operations,0),
    firstFailureId:rows.find(r=>r.status!=='verified_checked')?.id??null,
    maxAreaErrorMm2:Math.max(...rows.map(r=>r.maxAreaErrorMm2)),
    maxLengthErrorMm:Math.max(...rows.map(r=>r.maxLengthErrorMm))}
  const wasm = readFileSync(new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url))
  return {track:'E',schema:'kjdraw.geometry.identities.v1',seed,node:process.version,tolerance,
    wasmSha256:createHash('sha256').update(wasm).digest('hex'),summary,
    omitted:['exact set equivalence','exhaustive boundary coverage','arbitrary nonconvex offset formula'],rows}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const single = args[0]==='--case'
  if (args.length>(single?2:1) || (single && !args[1])) throw Error('Usage: node identities.mjs [report.json | --case ID]')
  const report = await runIdentities(single?args[1]:undefined)
  const text = JSON.stringify(report,null,2)+'\n'
  if (args.length && !single) writeFileSync(args[0],text)
  else process.stdout.write(text)
  if (report.summary.failed || report.summary.errors) process.exitCode = 1
}
