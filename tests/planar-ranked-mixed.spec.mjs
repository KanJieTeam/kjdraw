import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork as plain,computeAuditedAlgebraicNetwork as audited} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const R=2**28,H=1.3328245969406797e-78,Y=6.257685455511072e-37
const rad=5334481812020185*2**-147,deg=4775676464344631*2**-141
const options={maxAngularBits:96,angularWitness:'compact',angularContacts:'occupied',maxContactBranches:1}

// Start with the mixed-radian/degree contact chain in the rank-clause
// benchmark. Repeat a short arc both ways. The rectangular face also
// contains two tangent circles and a hole nested in the right circle.
// The left circle shares one half with a bulge and a reversed angle arc.
function fixture(n,mirror){
  const rows=[]
  for(let i=0;i<n;i++){
    for(const s of [mirror,-mirror]){
      const center=s===mirror?[(2*i+1)*H,-s*2*R*rad,0]:[2*i*H,mirror*Y,0]
      rows.push({center,radius:R,startAngle:s*rad,endAngle:s*rad,endAngleDegrees:s*deg,clockwise:s<0})
    }
  }
  rows.push({center:[0,mirror*(Y+1.4e-49),0],radius:R,startAngle:0,endAngle:-mirror*Math.PI/2,clockwise:mirror>0})
  const {endAngleDegrees,...a}=rows[0]
  rows.push({...rows[0]}, {...a,startAngleDegrees:endAngleDegrees,clockwise:!a.clockwise})
  const point=(x,y)=>[x*R,y*R,0]
  const segment=(a,b,bulge=0)=>({start:point(...a),end:point(...b),bulge})
  const box=[[-3.625,-2],[2,-2],[2,2],[-3.625,2]]
  const shell=rows.length
  for(let i=0;i<4;i++)rows.push(segment(box[i],box[(i+1)%4]))
  rows.push({center:point(-3,0),radius:R/2,clockwise:false},{center:point(-2,0),radius:R/2,clockwise:true},{center:point(-2,0),radius:R/8,clockwise:false})
  rows.push(segment([-2.5,-1],[-2.5,1]))
  rows.push(segment([-2.5,0],[-3.5,0],1))
  rows.push({center:point(-3,0),radius:R/2,startAngle:Math.PI,endAngle:0,clockwise:true})
  return {rows,shell}
}

// Validate incidence and ownership by source IDs. Two valid choices can
// assign different coordinates and vertex numbers to the short arc tips.
function check(input,n,opts,result){
  const {rows,shell}=input
  const {network:g,audit,embedding}=result
  assert.deepEqual(g.sources,rows)
  assert.equal(g.angularContacts,'occupied')
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components,audit.uses],
    [4*n+13,2*n+13,5,2*n+4,2*n+17])
  assert.equal(g.angleBounds.length,2*n+4)
  const angle=i=>g.angleBounds.find(a=>a.source===i)
  const endpoints=i=>[angle(i).start,angle(i).end]
  assert.deepEqual(endpoints(shell-2),endpoints(0))
  assert.deepEqual(endpoints(shell-1),endpoints(0).reverse())
  assert.equal(new Set(Array.from({length:2*n+1},(_,i)=>endpoints(i)).flat()).size,4*n+2)
  for(const a of g.angleBounds){
    assert.equal(a.bits,96)
    assert.notEqual(a.start,a.end)
    if(a.source<2*n)assert.deepEqual([a.startExact,a.endExact],[false,false])
  }
  const triples=g.edges.filter(e=>e.uses.length===3).map(e=>e.uses.map(u=>[u.source,u.reverse]))
  assert.deepEqual(triples,[
    [[0,false],[shell-2,false],[shell-1,true]],
    [[shell+4,false],[shell+8,false],[shell+9,true]],
  ])
  const incident=g.points.map(()=>[])
  for(const e of g.edges){
    incident[e.from].push(e.uses[0].source)
    incident[e.to].push(e.uses[0].source)
  }
  // At the common tangent vertex each of the two circles and the line
  // contributes two directed germs. Duplicate copies add no extra germ.
  assert.deepEqual(incident.filter(ids=>ids.length>2).map(ids=>ids.sort((a,b)=>a-b)),
    [[4,4,5,5,7,7].map(i=>i+shell)])
  const walk=w=>g.walks[w].map(h=>g.edges[h>>1].uses[0].source).sort((a,b)=>a-b)
  const faceOf=id=>g.faces.find(f=>f.shell!==null&&walk(f.shell)[0]===id)
  const exterior=g.faces.find(f=>f.shell===null)
  assert.deepEqual(exterior.holes.map(walk),[[shell,shell+1,shell+2,shell+3]])
  const holes=faceOf(shell).holes.map(walk).sort((a,b)=>a[0]-b[0])
  assert.deepEqual(holes,[
    ...Array.from({length:2*n+1},(_,i)=>[i,i]),
    [4,4,5,5,7,7,7,7].map(i=>i+shell),
  ])
  assert.deepEqual(faceOf(shell+4).holes,[])
  assert.deepEqual(faceOf(shell+5).holes.map(walk),[[shell+6,shell+6]])
  assert.deepEqual(faceOf(shell+6).holes,[])
  const raw=rows.map(s=>'bulge' in s?[s.start[0],s.start[1],s.bulge,s.end[0],s.end[1]]:s)
  const json=JSON.parse(JSON.stringify(g))
  assert.equal(checkNetwork(raw,json,opts).components,embedding.components)
  const independent=auditNetwork(raw,json,opts)
  assert.equal(independent.uses,audit.uses)
  assert.equal(independent.tangencies,3)
  assert.equal(independent.topology.faces,5)
}

for(const n of [2,3])for(const mirror of [1,-1]){
  test('ranked recovery keeps shared cuts, the triple tangency and nested holes ('+n+', '+mirror+')',async()=>{
    const input=fixture(n,mirror),{rows}=input
    const original=structuredClone(rows)
    for(const run of [plain,audited]){
      await assert.rejects(run(rows,options),error=>{
        const d=error.details
        return d?.status==='refused'&&d.code==='precision_exhausted'&&d.contactSearch==='truncated'&&
          d.branchesTried===1&&d.pendingDepth>0
      })
    }
    const wide={...options,maxContactBranches:4}
    const reference=await audited(rows,wide)
    check(input,n,wide,reference)
    assert.deepEqual(await plain(rows,{...options,maxContactBranches:'all'}),reference.network)
    const ranked={...options,contactRecovery:'ranked'}
    const recovered=await audited(rows,ranked)
    check(input,n,ranked,recovered)
    assert.deepEqual(await plain(rows,ranked),recovered.network)
    assert.deepEqual(rows,original)
  })
}

// A separate, otherwise unambiguous circle contains one ranked axis tip
// followed by an interior tip. The smallest unconstrained candidate in
// the latter's cell would coincide with the axis proxy at distance 1/D.
for(const k of [2,-1]){
  test('recovery respects the fixed axis frontier on a separate circle ('+k+')',async()=>{
    const {rows}=fixture(2,1)
    const D=2**96
    rows.push({center:[0,1.5*R,0],radius:R/32,startAngle:k/(2*D),endAngle:k/D,clockwise:k<0})
    const original=structuredClone(rows)
    const raw=rows.map(s=>'bulge' in s?[s.start[0],s.start[1],s.bulge,s.end[0],s.end[1]]:s)
    await assert.rejects(audited(rows,options),e=>e.details?.contactSearch==='truncated'&&e.details.branchesTried===1)
    for(const opts of [{...options,maxContactBranches:4},{...options,contactRecovery:'ranked'}]){
      const {network:g,embedding,audit}=await audited(rows,opts)
      assert.deepEqual(await plain(rows,opts),g)
      assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components],[23,18,5,9])
      const source=rows.length-1
      const {start,end,bits}=g.angleBounds.find(a=>a.source===source)
      assert.notEqual(start,end)
      assert.equal(bits,96)
      const edges=g.edges.filter(e=>e.uses.some(u=>u.source===source))
      assert.equal(edges.length,1)
      assert.deepEqual([edges[0].from,edges[0].to],[start,end])
      const json=JSON.parse(JSON.stringify(g))
      assert.equal(checkNetwork(raw,json,opts).components,9)
      const external=auditNetwork(raw,json,opts)
      assert.equal(external.uses,audit.uses)
      assert.equal(external.tangencies,3)
    }
    assert.deepEqual(rows,original)
  })
}
