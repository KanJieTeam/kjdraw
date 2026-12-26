import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {gridNetworkInput,gridNetworkCounts,checkGridNetwork} from './algebraic-grid-network.mjs'

const graph=async(n,options)=>JSON.parse(JSON.stringify(
  await computeAlgebraicNetwork(gridNetworkInput(n,options))))

test('grid sizes straddle 2^17 open spans by exactly one',()=>{
  for(const extra of [0,1,2]){
    const options={rows:256,extra}
    const counts=gridNetworkCounts(255,options)
    assert.equal(counts.edges,131071+extra)
    assert.equal(counts.boundedFaces,254*255)
    assert.equal(counts.bridges,1022+extra)
    assert.equal(gridNetworkInput(255,options).length,511+extra)
  }
})

test('grid oracle checks all cells, attached tails, square holes and detached wires',async()=>{
  for(const [n,options] of [
    [2,{}],[2,{holes:true}],[7,{rows:3,extra:1,rotate:true}],
    [4,{rows:7,extra:2,holes:true}],[12,{rotate:true,holes:true}],
    [89,{rows:90,extra:2,holes:true,rotate:true}],[90,{}],
  ]){
    const g=await graph(n,options)
    assert.deepEqual(checkGridNetwork(n,g,options),gridNetworkCounts(n,options))
  }
})

test('grid oracle catches corrupted events, uses, walk order and hole assignments',async()=>{
  const n=4, options={rows:6,holes:true,rotate:true,extra:2}
  const g=await graph(n,options)
  checkGridNetwork(n,g,options)
  const shell=g.faces.find(f=>f.shell!==null&&f.holes.length===0).shell
  const [i,j]=g.faces.flatMap((f,i)=>i&&f.holes.length?[i]:[])
  const outside=g.faces[0].holes[0]
  for(const mutate of [
    h=>{h.sources[0].start[0]++},
    h=>{h.points[1].x=String(BigInt(h.points[1].x)+1n)},
    h=>{h.points[0].u='1';h.points[0].r='2'},
    h=>{h.points[0].w='0'},
    h=>{h.points[0]=h.points[1]},
    h=>{h.edges[0].to=h.edges[0].from},
    h=>{h.edges[0].uses[0].source++},
    h=>{h.edges[0].uses[0].reverse=!h.edges[0].uses[0].reverse},
    h=>{h.edges[0].uses.push({...h.edges[0].uses[0]})},
    h=>{h.walks[shell].reverse()},
    h=>{h.walks[outside].pop()},
    h=>{h.walks[outside][0]=h.walks[shell][0]},
    h=>{h.faces[1].shell=h.faces[2].shell},
    h=>{const a=h.faces[i],b=h.faces[j]; [a.holes,b.holes]=[b.holes,a.holes]},
    h=>{h.faces[0].holes[0]=shell},
    // Exchange both full excursions at the lower left corner. Every dart
    // is still present, the walk still closes and its area is unchanged.
    h=>{
      const path=h.walks[outside]
      const first=path.findIndex((d,k)=>h.edges[d>>1].uses[0].source===0&&
        h.edges[path[(k+1)%path.length]>>1].uses[0].source===options.rows+n)
      assert.ok(first>=0)
      const seq=path.slice(first).concat(path.slice(0,first))
      const pair=seq.slice(-2)
      assert.equal(h.edges[pair[0]>>1].uses[0].source,options.rows)
      h.walks[outside]=[...pair,...seq.slice(4,-2),...seq.slice(0,4)]
    },
  ]){
    const h=structuredClone(g)
    mutate(h)
    assert.throws(()=>checkGridNetwork(n,h,options))
  }
  // A different cycle start, and a consistent edge orientation reversal,
  // are legitimate representations and must not be rejected.
  const v=structuredClone(g)
  for(const loop of v.walks){
    loop.push(loop.shift())
    for(let k=0;k<loop.length;k++)if(loop[k]<2)loop[k]^=1
  }
  const edge=v.edges[0]
  ;[edge.from,edge.to]=[edge.to,edge.from]
  edge.uses[0].reverse=!edge.uses[0].reverse
  checkGridNetwork(n,v,options)
})


test('one span over the network budget is rejected without partial faces',async()=>{
  await assert.rejects(computeAlgebraicNetwork(gridNetworkInput(255,{rows:256,extra:2})),e=>
    e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
})
