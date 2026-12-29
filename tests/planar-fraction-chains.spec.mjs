import test from 'node:test'
import assert from 'node:assert/strict'
import {solveFractions,compileFractions} from '../scripts/benchmarks/planar/algebraic-fraction-chains.mjs'
import {solveRanks,checkRanks} from '../scripts/benchmarks/planar/algebraic-rank-solver.mjs'

const full={lo:()=>true,hi:()=>true}
const above=(n,d)=>[1,'ge',(p,q)=>p*d>n*q]
const below=(n,d)=>[1,'le',(p,q)=>p*d<n*q]

test('each earlier lower bound can block a later upper through an intermediate row',()=>{
  const rows=Array(5).fill({lo:-1n<<900n,hi:1n<<900n})
  const chains=[[3,1,0],[2,4]]
  const k=1n<<830n
  const clauses=[
    [[3,'ge',k],[2,'ge',k]],
    [[3,'ge',k],[4,'le',k]],
    [[0,'le',k+1n],[2,'ge',k]],
    [[0,'le',k+1n],[4,'le',k]],
  ]
  const model={rows,chains,clauses}
  const proof=solveRanks(model)
  assert.equal(proof.ok,false)
  assert.equal(checkRanks(model,proof),true)
  const broken=structuredClone(proof)
  broken.paths[1]=broken.paths[0]
  assert.throws(()=>checkRanks(model,broken))
  for(let i=0;i<4;i++){
    const reduced={...model,clauses:clauses.filter((_,j)=>i!==j)}
    const answer=solveRanks(reduced)
    assert(answer.ok&&checkRanks(reduced,answer))
  }
})

function gcd(a,b){while(b)[a,b]=[b,a%b];return a}
function sites(D){
  const list=[]
  for(let d=2n;d<=D;d++)for(let n=1n;n<d;n++)if(gcd(n,d)===1n)list.push([n,d])
  list.sort(([a,b],[c,d])=>Number(a*d-b*c))
  return list
}

test('the sparse table covers every strict and inclusive lower cut, including sentinels',()=>{
  for(let D=1n;D<=20n;D++){
    const all=sites(D)
    for(const [a,b] of [[0n,1n],...all,[1n,1n]])for(const strict of [true,false]){
      const lo=(p,q)=>strict?p*b>a*q:p*b>=a*q
      const input={D,rows:[{lo,hi:full.hi},full,full,full],chains:[[0,1,2,3]],clauses:[]}
      const {sites:[table]}=compileFractions(input)
      const expected=all.filter(([n,d])=>lo(n,d)).slice(0,4)
      assert.deepEqual(table.filter(([n,d])=>lo(n,d)),expected)
      assert.equal(solveFractions(input).result.ok,expected.length===4)
    }
  }
})

test('directional power signs on two chains agree with complete rational enumeration',()=>{
  let seed=4271
  const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n}
  let yes=0,no=0
  for(let trial=0;trial<512;trial++){
    const D=BigInt(2+random(6)),all=sites(D)
    function term(i,op){
      const h=BigInt(random(17)-8)
      // A line threshold on x = (1-u²)/(1+u²), including strict ties.
      const sign=(n,d)=>8n*(d*d-n*n)-h*(d*d+n*n)
      return [i,op,op==='ge'?(n,d)=>sign(n,d)<0n:(n,d)=>sign(n,d)>0n]
    }
    const choose=()=>term(random(4),random(5)<2?'ge':'le')
    const clauses=Array.from({length:1+random(7)},()=>random(4)?[choose(),choose()]:[choose()])
    const rows=Array.from({length:4},()=>({lo:random(5)?full.lo:term(0,'ge')[2],
      hi:random(5)?full.hi:term(0,'le')[2]}))
    const chains=[[2,1],[3,0]]
    const allowed=rows.map(({lo,hi})=>all.map(([n,d],i)=>lo(n,d)&&hi(n,d)?i:-1).filter(i=>i>=0))
    const ok=allowed[2].some(a=>allowed[1].some(b=>a<b&&allowed[3].some(c=>allowed[0].some(d=>{
      if(c>=d)return false
      const ranks=[d,b,a,c]
      return clauses.every(cl=>cl.some(([i,,test])=>test(...all[ranks[i]])))
    }))))
    assert.equal(solveFractions({D,rows,chains,clauses}).result.ok,ok,'trial '+trial)
    if(ok)yes++
    else no++
  }
  assert(yes>0&&no>0)
})

test('96-bit strict neighbouring walls and consecutive slots on both faces of a constraint',()=>{
  const D=1n<<96n,Q=66887831986320740963243483615n
  const rows=[full,full,full],chains=[[1,0,2]]
  for(let width=1n;width<=6n;width++){
    const clauses=[[above(1n,Q)],[[2,'le',below(1n,Q-width)[2]]]]
    const {result,values}=solveFractions({D,rows,chains,clauses})
    assert.equal(result.ok,width>=4n)
    if(result.ok)assert.deepEqual(values,[[1n,Q-2n],[1n,Q-1n],[1n,Q-3n]])
  }
})
