// Two sparse families with exact topology but nearly complete overlap
// of the conservative contact boxes. Run with a fresh report filename.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {computeAlgebraicNetwork,computeAuditedAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'

export function sparseInput({kind,n,delta=[160000,160000],line=false,tail}) {
  if (kind==='branches') {
    // At each +2 step the radius grows by 8, center distance <= sqrt(8).
    // Different chains are >223000 apart for these fixtures. The midpoint
    // segment is >110000 from either chain. Radii are all below 109000.
    const [dx,dy]=delta
    assert.ok(n>=2&&n<=2048&&Math.hypot(dx,dy)>226000)
    const input=Array.from({length:n},(_,i)=>({
      center:[dx*(i%2)+i,dy*(i%2)+i%3,0],radius:100000+4*i,clockwise:false,
    }))
    if(line)input.push({start:[dx/2,dy/2,0],end:[dx/2+1,dy/2+1,0],bulge:0})
    return input
  }
  assert.equal(kind,'short')
  // All angle intervals are disjoint and in (0, 2.84). A final arc
  // with endpoints (-255,+/-32) has center (0,0), radius 257 and
  // half sweep 2*atan(1/16)<1/8. It starts strictly beyond 3 radians.
  assert.ok(n>0&&n<=8192)
  const denominator=n<=1450?1024:8192
  const ring={center:[0,0,0],radius:257,clockwise:false}
  const input=Array.from({length:n},(_,i)=>({...ring,startAngle:(2*i+1)/denominator,endAngle:(2*i+2)/denominator}))
  if(tail==='bulge')input.push({start:[-255,32,0],end:[-255,-32,0],bulge:1/16})
  if(tail==='circle')input.push(ring)
  return input
}

export function expected({kind,n,line=false,tail}) {
  const k=Number(line)
  if(kind==='branches')return {vertices:2*n+2*k,edges:2*n+k,faces:n+1,walks:2*n+k,components:n+k,uses:2*n+k,spans:2*n+k}
  if(tail==='circle')return {vertices:2*n+2,edges:2*n+2,faces:2,walks:2,components:1,uses:3*n+2,spans:n+2}
  const m=n+Number(tail==='bulge')
  return {vertices:2*m,edges:m,faces:1,walks:m,components:m,uses:m,spans:m}
}

export function verifySparse(config,g) {
  const {kind,n,tail}=config,{vertices,edges,faces,walks,uses}=expected(config)
  assert.deepEqual(g.sources,sparseInput(config))
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length,g.walks.length],[vertices,edges,faces,walks])
  const owner=new Int32Array(2*edges).fill(-1),slots=g.sources.map(()=>[])
  const from=h=>h&1?g.edges[h>>1].to:g.edges[h>>1].from
  for(const [id,f] of g.faces.entries()) {
    assert.equal(f.shell===null,id===0)
    for(const w of id?[f.shell,...f.holes]:f.holes) {
      const walk=g.walks[w]
      assert.ok(walk.length)
      for(const [j,h] of walk.entries()) {
        assert.equal(owner[h],-1)
        assert.equal(from(h^1),from(walk[(j+1)%walk.length]))
        owner[h]=id
      }
    }
  }
  assert.ok(!owner.includes(-1))
  for(const [j,e] of g.edges.entries()) {
    assert.ok(e.uses.length>=1)
    for(const u of e.uses) {
      assert.equal(typeof u.reverse,'boolean')
      slots[u.source].push({h:2*j+Number(u.reverse),half:u.half})
    }
  }
  assert.equal(slots.reduce((s,row)=>s+row.length,0),uses)
  const points=g.points.map(p=>{
    assert.ok(BigInt(p.w)>0n)
    assert.ok(!BigInt(p.r)||(!BigInt(p.u)&&!BigInt(p.v)))
    const d=2**g.exponent
    return [Number(p.x)/Number(p.w)*d,Number(p.y)/Number(p.w)*d]
  })
  function endpoint(id,xy) {
    const p=g.points[id],scale=BigInt(Math.max(0,g.exponent)),w=BigInt(p.w)<<BigInt(Math.max(0,-g.exponent))
    for(const [j,a] of [p.x,p.y].entries())assert.equal(BigInt(a)<<scale,BigInt(xy[j])*w)
  }
  if(kind==='branches') {
    const inside=slots.slice(0,n).map(([{h}])=>owner[h])
    assert.ok(!inside.includes(0)&&new Set(inside).size===n)
    for(const [i,s] of g.sources.entries()) {
      if(i<n) {
        assert.deepEqual(slots[i].map(u=>u.half).sort(),[0,1])
        const [x,y]=s.center
        for(const {h,half} of slots[i]) {
          assert.equal(owner[h],inside[i])
          assert.equal(owner[h^1],inside[i+2]??0)
          const d=half?-s.radius:s.radius
          endpoint(from(h),[x-d,y])
          endpoint(from(h^1),[x+d,y])
        }
      } else {
        assert.equal(slots[i].length,1)
        const [{h}]=slots[i]
        endpoint(from(h),s.start)
        endpoint(from(h^1),s.end)
        assert.deepEqual([owner[h],owner[h^1]],[0,0])
      }
    }
    return
  }
  const full=tail==='circle'
  const ring=new Set(full?slots[n].map(u=>u.h):[])
  if(full) {
    assert.equal(ring.size,edges)
    for(const h of ring)assert.deepEqual([owner[h],owner[h^1]],[1,0])
  }
  assert.equal(g.angleBounds.length,n)
  let last=Infinity
  for(let i=0;i<n;i++) {
    const s=g.sources[i],b=g.angleBounds[i]
    assert.equal(slots[i].length,1)
    const [{h}]=slots[i]
    assert.deepEqual([b.source,b.start,b.end],[i,from(h),from(h^1)])
    if(full)assert.ok(ring.has(h))
    else assert.deepEqual([owner[h],owner[h^1]],[0,0])
    for(const [id,t] of [[b.start,s.startAngle],[b.end,s.endAngle]]) {
      const [x,y]=points[id]
      // Endpoint sanity only. Order and disjointness follow from
      // monotonicity on the upper semicircle, not the trig approximation.
      assert.ok(x<last&&y>0&&Math.hypot(x-257*Math.cos(t),y-257*Math.sin(t))<1e-10)
      last=x
    }
  }
  if(tail==='bulge') {
    assert.equal(slots[n].length,1)
    const [{h}]=slots[n]
    assert.deepEqual([owner[h],owner[h^1]],[0,0])
    endpoint(from(h),g.sources[n].start)
    endpoint(from(h^1),g.sources[n].end)
  }
}

const hash=b=>createHash('sha256').update(b).digest('hex')
const files=['./algebraic-contact-sparse.mjs',...['assets/kjcontour.wasm','planar-contours.js',
  'geometry/network-embedding.js','geometry/contour-wasm.js','geometry/algebraic-boundary.js',
  'geometry/arc-certificate.js','geometry/network-sweep.js'].map(f=>'../../../packages/kjdraw-sdk/src/'+f)]
const versions=()=>Object.fromEntries(files.map(f=>[f,hash(readFileSync(new URL(f,import.meta.url)))]))
async function evaluate(config) {
  const input=sparseInput(config),counts=expected(config)
  const row={config,expected:counts,inputSha256:hash(JSON.stringify(input)),allPairs:counts.spans*(counts.spans-1)/2}
  let phase='ordinary'
  try {
    const raw=await computeAlgebraicNetwork(input)
    verifySparse(config,raw)
    row.graphSha256=hash(JSON.stringify(raw))
    phase='audited'
    const {network,audit,embedding}=await computeAuditedAlgebraicNetwork(input)
    assert.equal(hash(JSON.stringify(network)),row.graphSha256)
    assert.equal(audit.spans,counts.spans)
    if(audit.method==='atom-sweep') {
      // pairs only measures work before switching to the sweep. The
      // leftmost point of the bulge arc splits that edge into two branches.
      assert.ok(Number.isSafeInteger(audit.pairs)&&audit.pairs>=0&&audit.pairs<=row.allPairs)
      assert.equal(audit.branches,counts.edges+Number(config.tail==='bulge'))
      assert.ok(Number.isSafeInteger(audit.branchPairs)&&audit.branchPairs>=0&&audit.branchPairs<=3*audit.branches)
    } else {
      assert.equal(audit.pairs+(audit.separatedPairs??0)+(audit.equivalentPairs??0),row.allPairs)
    }
    assert.equal(audit.uses,counts.uses)
    assert.equal(embedding.components,counts.components)
    Object.assign(row,{audit,embedding,status:'checked'})
  } catch(e) {
    row.phase=phase
    row.status=e.details?.status==='refused'?'refused':'failed'
    row.reason=e.details?.reason??e.message.slice(0,300)
    process.exitCode=1
  }
  console.log(config,row.status,row.reason??row.audit)
  return row
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  assert.equal(process.argv.length,3,'Supply a fresh filename')
  const before=versions(),rows=[]
  for(const config of [
    {kind:'branches',n:724},{kind:'branches',n:724,line:true},
    {kind:'branches',n:725,delta:[-150000,180000]},
    {kind:'short',n:1449},{kind:'short',n:1447,tail:'bulge'},
    {kind:'short',n:1448,tail:'bulge'},{kind:'short',n:1447,tail:'circle'},
    {kind:'branches',n:2048,delta:[-164000,-170000],line:true},
    {kind:'short',n:8191,tail:'bulge'},
  ]) {
    rows.push(await evaluate(config))
    globalThis.gc?.()
  }
  assert.deepEqual(versions(),before)
  const summary={ordinary:rows.filter(row=>row.graphSha256).length,checked:0,failed:0,refused:0}
  for(const row of rows)summary[row.status]++
  console.log(summary)
  writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.contact-sparse.v1',versions:before,
    node:process.version,summary,rows})+'\n',{flag:'wx'})
}
