import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork,computeAuditedAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

function line(k,a,b) {
  return {start:[a,k*a,0],end:[b,k*b,0],bulge:0}
}

async function verify(rows) {
  const g=await computeAlgebraicNetwork(rows)
  const {network}=await computeAuditedAlgebraicNetwork(rows)
  assert.deepEqual(g,network)
  const paths=rows.map(()=>[])
  for(const {from,to,uses} of g.edges)for(const {source,reverse} of uses)
    paths[source].push(reverse?[to,from]:[from,to])
  return {g,uses:e=>paths[rows.indexOf(e)]}
}

test('a collinear outlier cuts a later member of a mixed pencil beyond the representative',async()=>{
  const short=line(0,0,1),long=line(0,4,-1),outlier=line(0,2,3)
  const fans=Array.from({length:260},(_,i)=>[line(i+1,-2,2),line(i+1,1,-1)]).flat()
  const circles=Array.from({length:16},(_,i)=>({center:[0,0,0],radius:1024+i,clockwise:false}))
  for(const rows of [[short,long,...fans,outlier,...circles],[outlier,...circles,...fans.reverse(),short,long]]){
    const {g,uses}=await verify(rows)
    assert.deepEqual([uses(short).length,uses(long).length,uses(outlier).length],[1,5,1])
    for(const ray of [short,outlier]){
      const [[u,v]]=uses(ray)
      assert.ok(uses(long).some(([a,b])=>u===b&&v===a))
    }
    assert.equal(g.faces.length,17)
    assert.equal(g.edges.length,4*260+5+2*16)
  }
})

test('interior witnesses remain transverse when all first representatives end at the hub',async()=>{
  const rows=[]
  for(let k=1;k<=96;k++) rows.push(line(k,0,2),line(k,-1,1),line(k,1,-1))
  const {g,uses}=await verify(rows)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[289,288,1])
  const hub=g.points.findIndex(p=>!BigInt(p.x)&&!BigInt(p.y))
  assert.ok(hub>=0)
  for(let i=0;i<rows.length;i+=3){
    const a=uses(rows[i+1]),b=uses(rows[i+2])
    assert.equal(a.length,2)
    assert.ok(a.every(e=>e.includes(hub)))
    assert.deepEqual(a.map(([x,y])=>[y,x]),b)
  }
})

test('over eight co-circular trims retain bulge contacts at a shared tangency',async()=>{
  const rows=[],checks=[]
  const marks=[180,210,225,240,270,300,315,330,360]
  for(let r=1;r<=64;r++){
    const curve={start:[r,r,0],end:[-r,r,0],bulge:-1}
    const arcs=[]
    for(let j=0;j<8;j++)for(const width of [1,2]){
      if(j+width>8)continue
      const a=marks[j],b=marks[j+width]
      arcs.push({center:[0,r,0],radius:r,clockwise:false,startAngleDegrees:a,endAngleDegrees:b,
        startAngle:a*Math.PI/180,endAngle:b*Math.PI/180})
    }
    rows.push(...arcs,curve)
    checks.push({curve,arcs})
  }
  const {g,uses}=await verify(rows)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[513,512,1])
  for(const {curve,arcs} of checks){
    const path=uses(curve)
    assert.equal(path.length,8)
    for(const [i,arc] of arcs.entries()){
      assert.equal(uses(arc).length,1+i%2)
      for(const [x,y] of uses(arc))assert.ok(path.some(([u,v])=>u===y&&v===x))
    }
  }
})
