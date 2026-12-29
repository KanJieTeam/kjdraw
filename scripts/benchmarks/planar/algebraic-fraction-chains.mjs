// Independent offline bridge from monotone exact comparisons to integer
// ranks. One chain shares a chart and an order D. Rows need not be near
// their neighbours. No binary64 spacing or two-neighbour premise is used.
import assert from 'node:assert/strict'
import {solveRanks,checkRanks} from './algebraic-rank-solver.mjs'

function accepts(test,n,d){
  const yes=test(n,d)
  assert.equal(typeof yes,'boolean')
  return yes
}

// Adjacent order-D sites bracketing a false-to-true cut. The exterior
// sentinels are forced false and true, respectively, and are never queried.
function first(D,lower){
  let a=0n,b=1n,c=1n,d=1n
  while(b+d<=D){
    const right=accepts(lower,a+c,b+d)
    const cap=right?(D-d)/b:(D-b)/d
    let lo=1n,hi=cap+1n
    while(lo+1n<hi){
      const k=(lo+hi)>>1n
      const same=right?accepts(lower,c+k*a,d+k*b):!accepts(lower,a+k*c,b+k*d)
      if(same)lo=k
      else hi=k
    }
    if(right){c+=lo*a;d+=lo*b}
    else{a+=lo*c;b+=lo*d}
  }
  assert(c*b-a*d===1n&&b<=D&&d<=D)
  if(c<d)assert(accepts(lower,c,d))
  if(a)assert(!accepts(lower,a,b))
  return {a,b,c,d}
}

function compare(x,y){
  const v=x.c*y.d-y.c*x.d
  return v===0n?0:v>0n?1:-1
}

// If a new run starts before the old one ends, the next site is already
// known. Restart only when the new lower cut skips an unneeded interval.
function candidates(D,seeds){
  seeds.sort(compare)
  const out=[]
  let j=0,remaining=0,start
  while(j<seeds.length||remaining){
    if(!remaining)start=seeds[j]
    const {a,b,c,d}=start
    if(c===d)break
    while(j<seeds.length&&compare(seeds[j],start)===0)
      remaining=Math.max(remaining,seeds[j++].length)
    out.push([c,d])
    remaining--
    if(remaining){
      const k=(D+b)/d
      start={a:c,b:d,c:k*c-a,d:k*d-b}
    }
  }
  return out
}

function boundary(sites,test,lower){
  let a=0,b=sites.length
  while(a<b){
    const k=Math.floor((a+b)/2)
    if(accepts(test,...sites[k])===lower)b=k
    else a=k+1
  }
  return BigInt(lower?a:a-1)
}

// lo and ge are increasing predicates, hi and le decreasing. They must
// be pure and exact on reduced 0 < n/d < 1. A strict wall must reject
// equality. These are input requirements, not inferred from a sample.
export function compileFractions({D,rows,chains,clauses}){
  assert(typeof D==='bigint'&&D>=1n&&Array.isArray(rows)&&Array.isArray(chains)&&Array.isArray(clauses))
  const index=i=>Number.isSafeInteger(i)&&i>=0&&i<rows.length
  const seen=new Set(),blocks=[],sites=[]
  for(const path of chains){
    assert(Array.isArray(path))
    for(const i of path){
      assert(index(i)&&!seen.has(i))
      seen.add(i)
    }
    if(path.length)blocks.push(path)
  }
  const lower=[]
  for(const [i,r] of rows.entries()){
    assert(typeof r.lo==='function'&&typeof r.hi==='function')
    if(!seen.has(i))blocks.push([i])
    lower.push([r.lo])
  }
  for(const clause of clauses){
    assert(Array.isArray(clause)&&(clause.length===1||clause.length===2))
    for(const term of clause){
      assert(Array.isArray(term)&&term.length===3)
      const [i,op,test]=term
      assert(index(i)&&(op==='ge'||op==='le')&&typeof test==='function')
      if(op==='ge')lower[i].push(test)
    }
  }
  for(const chain of blocks){
    const seeds=[]
    for(const [k,i] of chain.entries())for(const l of lower[i])
      seeds.push({...first(D,l),length:chain.length-k})
    const table=candidates(D,seeds)
    for(const i of chain)sites[i]=table
  }
  return {sites,model:{
    rows:rows.map(({lo,hi},i)=>({lo:boundary(sites[i],lo,true),hi:boundary(sites[i],hi,false)})),
    chains:blocks,
    clauses:clauses.map(c=>c.map(([i,op,test])=>[i,op,boundary(sites[i],test,op==='ge')]))
  }}
}

export function solveFractions(input){
  const {sites,model}=compileFractions(input)
  const result=solveRanks(model)
  checkRanks(model,result)
  if(!result.ok)return {model,result}
  const values=result.ranks.map((v,i)=>sites[i][Number(v)])
  for(const [i,[n,d]] of values.entries()){
    const r=input.rows[i]
    assert(n>0n&&n<d&&d<=input.D&&accepts(r.lo,n,d)&&accepts(r.hi,n,d))
  }
  for(const c of input.clauses)assert(c.some(([i,,test])=>accepts(test,...values[i])))
  for(const path of input.chains)for(let k=1;k<path.length;k++){
    const [a,b]=values[path[k-1]],[c,d]=values[path[k]]
    assert(a*d<c*b)
  }
  return {model,result,values}
}
