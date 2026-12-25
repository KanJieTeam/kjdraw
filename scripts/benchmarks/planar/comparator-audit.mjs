// Reproduce the six shared-edge differences directly, then reconcile Track C
// against a suite A-C.json generated with KJDRAW_COMPARE enabled.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {cases} from './cases.mjs'
import {verify} from './verify.mjs'

const [probe, reportPath] = process.argv.slice(2)
if (!probe || !reportPath) throw Error('Usage: node comparator-audit.mjs PROBE A-C.json')
const {reports,fixtures:recorded} = JSON.parse(readFileSync(reportPath,'utf8'))
const fixtures = [...cases()]
assert.equal(recorded.length,fixtures.length)
for (const [i,f] of fixtures.entries()) {
  assert.equal(JSON.stringify(recorded[i].request),JSON.stringify(f.request),f.request.id)
}
const rows = name => {
  const report = reports.find(r=>r.engine===name)
  assert.ok(report,'Missing '+name+' report. Enable KJDRAW_COMPARE.')
  return report.rows
}
const ids = fixtures => fixtures.map(f=>f.request.id).sort()
const shared = fixtures.filter(f=>/^square-(0|1048576|99000000)-1-(union|intersection)$/.test(f.request.id))
assert.equal(shared.length,6)

for (const engine of ['cavalier','cavalier-local']) {
  const failures = rows(engine).filter(r=>r.status==='silent_wrong')
  assert.deepEqual(failures.map(r=>r.id).sort(),ids(shared))
  for (const f of shared) {
    const {id,contours,operation,tolerance} = f.request
    const [[x,y],[right]] = contours[0]
    const s = right-x
    const square = u => [[u,y,0],[u+s,y,0],[u+s,y+s,0],[u,y+s,0]]
    assert.deepEqual(contours,[square(x),square(right)])
    const [ox,oy] = engine==='cavalier-local'?[x,y]:[0,0]
    const args = [operation,x-ox,y-oy,s,tolerance].map(String)
    const [raw,filtered] = execFileSync(resolve(probe),args,{encoding:'utf8'})
      .trim().split(/\r?\n/).map(s=>JSON.parse(s))
    const retraced = raw.filter(r=>r.area===0)
    assert.equal(retraced.length,1)
    const edge = retraced[0]
    assert.deepEqual(edge.overlap,[true,true])
    assert.deepEqual(edge.vertices.map(([u,v,b])=>[u+ox,v+oy,Math.abs(b)]).sort((a,b)=>a[1]-b[1]),
      [[right,y,0],[right,y+s,0]])
    assert.deepEqual(raw.filter(r=>r.area!==0),filtered)
    assert.equal(filtered.length,operation==='union'?1:0)
    if (filtered.length) {
      assert.equal(filtered[0].vertices.length,6)
      assert.equal(filtered[0].area,2*s*s)
    }
    function score(rings) {
      const contours = rings.map(r=>({hole:false,vertices:r.vertices.map(([x,y,k])=>[x+ox,y+oy,k])}))
      return verify(f,{id,ok:true,contours,holes:0,exteriors:rings.length,area:rings.reduce((a,r)=>a+r.area,0)})
    }
    const before = score(raw)
    assert.deepEqual(before.failures,['components and holes'])
    assert.deepEqual(before.failures,failures.find(r=>r.id===id).failures)
    assert.equal(before.areaError,0)
    assert.equal(score(filtered).status,'verified_checked')
    console.log(JSON.stringify({engine,id,origin:[ox,oy],raw,filtered}))
  }
}

const large = fixtures.filter(f=>f.origin>=1e7)
const lines = large.filter(f=>f.shape!=='disk')
const chords = large.filter(f=>f.shape==='disk' && f.request.operation!=='offset')
const omitted = large.filter(f=>f.shape==='disk' && f.request.operation==='offset')
const clipper = rows('clipper2').filter(r=>r.large)
assert.deepEqual([large.length,lines.length,chords.length,omitted.length],[168,120,36,12])
assert.deepEqual(clipper.map(r=>r.id).sort(),ids([...lines,...chords]))
assert.deepEqual(clipper.filter(r=>r.track==='B-chords').map(r=>r.id).sort(),ids(chords))
console.log(JSON.stringify({track:'C',engine:'clipper2',lines:lines.length,chords:chords.length,omitted:ids(omitted)}))
