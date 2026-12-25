// Independent interchange checks. Run from the repository root with Node 22+.
import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const {createKJDrawSDK,exportCheckedPlanarContours,computePlanarContours,comparePlanarContourReadback} = await import(
  pathToFileURL('packages/kjdraw-sdk/src/index.js').href)

const source = 'packages/kjdraw-sdk/src/assets/kjcontour.wasm'
const digest=()=>createHash('sha256').update(readFileSync(source)).digest('hex')
const sha=digest()
const rows=[], refusals=[]
for (const x of [99_000_000,-99_000_000]) for(const y of [99_000_000,-99_000_000]) {
  for(const n of [1,2,3,5,8,21,64,511]) {
    const gap=n*2**-26
    const ring=(...p)=>({closed:true,vertices:p.map(([u,v,k=0])=>({point:[u+x,v+y,0],bulge:k}))})
    const disk=(u,v,r)=>ring([u-r,v,1],[u+r,v,1])
    const lower=ring([-4,0],[4,0,1])
    const box=ring([-2,4+gap],[2,4+gap],[2,6+gap],[-2,6+gap])
    const scenarios=[
      ['line-arc','union',lower,box],
      ['arc-arc','union',lower,disk(0,6+gap,2)],
      ['hole','difference',disk(0,0,10),disk(3+gap,1,3)],
      ['lens','intersection',disk(0,0,5),disk(4+gap,0,5)],
      ['casement','difference',ring([-10,-8],[10,-8],[10,8],[-10,8]),disk(3+gap,0,1)],
      ['mixed','intersection',lower,ring([-2+gap,-1],[3+gap,-1],[3+gap,6],[-2+gap,6])],
      ['oblique','intersection',disk(0,0,4),ring([-4+gap,-1],[3,-2],[4+gap,7],[-3,7])]
    ]
    for(const [family, operation,a,b] of scenarios){
      const request={operation,contours:[a,b],tolerance:1e-7}
      let geometry
      try {geometry=await computePlanarContours(request)}
      catch(e){
        if(e.details?.status!=='refused' && !e.message.startsWith('Contour operation refused:')) throw e
        refusals.push({family,n,x,y,reason:e.message})
        continue
      }
      if(operation==='union'){
        assert.equal(comparePlanarContourReadback([a,b],geometry.contours).status,'verified_checked')
      }
      const count=family==='line-arc'||family==='arc-arc'||family==='hole'||family==='casement'?2:1
      assert.equal(geometry.contours.length,count)
      assert.equal(geometry.contours.filter(r=>r.hole).length,Number(family==='hole'||family==='casement'))
      const expected=geometry.contours.map(c=>({hole:c.hole,v:c.vertices.map(({point,bulge})=>[point[0],point[1],bulge])}))
      const row={family,n,x,y,expected}
      for(const format of ['DXF','KJD']){
        const {data:serialized, readback}=await exportCheckedPlanarContours(request,format,'millimeter')
        assert.equal(readback.status,'verified_checked')
        if(format==='DXF')row.dxf=serialized
        const decoded=await createKJDrawSDK().readDocument(serialized,{format})
        assert.equal(decoded.header.units,'millimeter')
        const rings=decoded.listEntities().map(({payload})=>({closed:payload.closed,vertices:payload.vertices}))
        assert.equal(comparePlanarContourReadback(geometry.contours,rings).status,'verified_checked')
      }
      rows.push(row)
    }
  }
}
assert.equal(digest(),sha)
const child=spawnSync(process.env.KJDRAW_PYTHON || 'python',
  [fileURLToPath(new URL('./dxf-cycles.py',import.meta.url))],{
    input:JSON.stringify(rows),encoding:'utf8',windowsHide:true,timeout:120000,
  })
if(child.error) throw child.error
assert.equal(child.status,0,child.stderr)
const independent=JSON.parse(child.stdout)
assert.equal(independent.checked,rows.length)
const report={schema:'kjdraw.planar-dxf-cycles.v1',wasmSha256:sha,node:process.version,
  total:224,refusals,independent}
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify(report))
if(rows.length!==224 || refusals.length)process.exitCode=1
