// Standalone synthetic integration run. SDK generates the subject only.
// Run with node algebraic-audit-regression.mjs [suite] [--jsonl].
// Default output is aggregate only. --jsonl also emits individual
// network {raw,graph,evidence} or region {request,result,evidence} records.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {version,fingerprint} from './algebraic-audit-manifest.mjs'
import {suites,compareAnalytic} from './algebraic-audit-suites.mjs'
import {checkOrthogonalNetwork} from './orthogonal-network.mjs'
import {checkNetwork} from './algebraic-network-check.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {auditRegion} from './algebraic-audit-region.mjs'
import {checkRegionCase} from './algebraic-audit-region-cases.mjs'
import {checkNetworkRegion} from './algebraic-network-region-check.mjs'

const args=process.argv.slice(2),emit=args.includes('--jsonl')
const names=args.filter(a=>a!=='--jsonl')
assert.equal(new Set(names).size,names.length,'duplicate suite')
const before=version()
const {computeAlgebraicNetwork,computeAlgebraicNetworkRegion}=
  await import('../../../packages/kjdraw-sdk/src/index.js')
for (const suite of names.length?names:Object.keys(suites)) {
  assert.ok(Object.hasOwn(suites,suite),'unknown suite')
  const [cases,count]=suites[suite]
  const stats={checked:0,refused:0,inconclusive:0,failed:0}
  const seen=new Set(),digest=createHash('sha256')
  for (const fixture of cases()) {
    const {id,raw,expected}=fixture
    assert.ok(id && !seen.has(id),'missing or duplicate fixture id')
    seen.add(id)
    let stage='generate'
    try {
      let record
      if (suite==='regions') {
        const {request}=fixture
        const result=JSON.parse(JSON.stringify(await computeAlgebraicNetworkRegion(structuredClone(request))))
        stage='independent'
        const evidence=auditRegion(request,result)
        checkRegionCase(fixture,result,evidence)
        stage='frozen'
        const reference=checkNetworkRegion(request,result)
        stage='compare'
        assert.equal(reference.faces,evidence.windings.length)
        assert.equal(reference.filled,evidence.filledFaces.length)
        record=JSON.stringify({suite,id,request,result,evidence})
      } else {
        const request=raw.map(a=>Array.isArray(a)?
          {start:[a[0],a[1],0],end:[a[3],a[4],0],bulge:a[2]}:structuredClone(a))
        const graph=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(request)))
        stage='independent'
        const evidence=auditNetwork(raw,graph)
        stage='frozen'
        const reference=checkNetwork(raw,graph)
        stage='compare'
        assert.equal(reference.components,evidence.sections.exterior.length)
        if (expected) assert.deepEqual([evidence.vertices,evidence.edges,graph.faces.length-1],expected)
        if (suite==='grid') checkOrthogonalNetwork(fixture,graph)
        compareAnalytic(fixture,graph,evidence)
        record=JSON.stringify({suite,id,raw,graph,evidence})
      }
      digest.update(record+'\n')
      if (emit) console.log(record)
      stats.checked++
    } catch (error) {
      const status=stage==='generate' && error.details?.status==='refused'?'refused':
        stage!=='generate' && /budget|inconclusive/i.test(error.message)?'inconclusive':'failed'
      if (++stats[status]<=5) console.error(suite,id,stage,status,error.stack)
      process.exitCode=1
    }
  }
  assert.equal(seen.size,count)
  console.log(JSON.stringify({suite,...stats,sha256:digest.digest('hex')}))
}
const after=version()
const changed=Object.keys(before).filter(f=>before[f]!==after[f])
if (changed.length) throw new Error('inconclusive: sources changed during run '+changed.join(', '))
console.log(JSON.stringify({node:process.version,versionSha256:fingerprint(before),...(emit?{files:before}:{})}))
