// Track E extension. The previous result is always the input to the next call.
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {computePlanarContours} from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import {measuredArea,projection} from './identities.mjs'

const tolerance = 1e-7
export async function runChain(origin,seed,rounds=100,compute=computePlanarContours) {
  if (![0,99000000].includes(origin) || !Number.isSafeInteger(seed) || seed<0 || seed>0xffffffff ||
      !Number.isInteger(rounds) || rounds<1 || rounds>100) throw Error('Invalid chain parameters')
  let state=seed
  const random = () => (state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32
  const box=(a,b,h)=>({closed:true,vertices:[[a,-h],[b,-h],[b,h],[a,h]].map(
    ([x,y])=>({point:[origin+x,-origin+y,0],bulge:0}))})
  const report={origin,seed,rounds,operations:0,status:'verified_checked',maxLengthErrorMm:0,maxAreaErrorMm2:0,
    maxVertices:0,history:[]}
  let right=64, leftRadius=0, rightRadius=0, halfHeight=8
  let source=box(0,right,halfHeight)
  for (let round=1;round<=rounds;round++) {
    const d=(1+Math.floor(random()*16))/64
    const cut=right-(1+Math.floor(random()*16))/16
    const end=cut+(12+Math.floor(random()*20))/16
    report.history.push([d,cut,end])
    for (const operation of ['offset','intersection','union']) {
      const request={operation,contours:[source],tolerance}
      if (operation==='offset') {
        request.distance=d
        leftRadius+=d
        rightRadius=d
        right+=d
        halfHeight+=d
      } else if (operation==='intersection') {
        request.contours.push(box(-64,cut,halfHeight+3))
        right=cut
        rightRadius=0
      } else {
        request.contours.push(box(cut-1,end,halfHeight))
        right=end
      }
      report.operations++
      const failure=(status,reason)=>({...report,status,round,operation,reason,request})
      let result
      try { result=await compute(request) }
      catch(e) {
        if (e.details?.status!=='refused' && !e.message.startsWith('Contour operation refused:')) throw e
        return failure('refused',e.message)
      }
      const ring=result.contours[0]
      if (result.contours.length!==1 || ring.hole || !ring.closed ||
          !ring.vertices.some(v=>v.bulge)) return failure('silent_wrong','Expected one exterior with arcs')
      // The two left corner centres remain at (0, ±8). Clipping removes
      // the right fillets, then a rectangle extends the square end.
      const expected=2*halfHeight*(right+leftRadius)-(2-Math.PI/2)*(leftRadius**2+rightRadius**2)
      const areaError=Math.max(...[result.area,ring.area,measuredArea(ring.vertices)].map(a=>Math.abs(a-expected)))
      report.maxAreaErrorMm2=Math.max(report.maxAreaErrorMm2,areaError)
      if (!(areaError<=tolerance*2*(right+leftRadius+2*halfHeight))) return failure('silent_wrong','Area')
      for (let i=0;i<64;i++) {
        const x=Math.cos(i*Math.PI/32),y=Math.sin(i*Math.PI/32)
        const support=x<0 ? 8*Math.abs(y)+leftRadius :
          (right-rightRadius)*x+(halfHeight-rightRadius)*Math.abs(y)+rightRadius
        const error=Math.abs(projection(ring.vertices,origin,x,y)-support)
        report.maxLengthErrorMm=Math.max(report.maxLengthErrorMm,error)
        if (!(error<=tolerance)) return failure('silent_wrong','Support')
      }
      report.maxVertices=Math.max(report.maxVertices,ring.vertices.length)
      source={closed:true,vertices:ring.vertices}
    }
  }
  return report
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const rows=[]
  for (const seed of [0x4b4a,2026,9973,48301]) {
    for (const origin of [0,99000000]) rows.push(await runChain(origin,seed))
  }
  const bytes=readFileSync(new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url))
  const report={schema:'kjdraw.geometry.chain.v1',wasmSha256:createHash('sha256').update(bytes).digest('hex'),
    tolerance,units:'mm',rows}
  const output=JSON.stringify(report,null,2)+'\n'
  if (process.argv[2]) writeFileSync(process.argv[2],output,{flag:'wx'})
  else process.stdout.write(output)
  if (rows.some(r=>r.status!=='verified_checked')) process.exitCode=1
}
