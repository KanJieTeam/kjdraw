// Offline oracle for ordered integer domains with unary or binary obligations.
// A literal 2*i + bit selects alternative bit of clause i. A missing second
// alternative is false. All physical thresholds are computed by the caller.
import assert from 'node:assert/strict'

function layout({rows,chains,clauses}){
  assert(Array.isArray(rows)&&Array.isArray(chains)&&Array.isArray(clauses))
  assert(clauses.length<2**30)
  const index=i=>Number.isSafeInteger(i)&&i>=0&&i<rows.length
  const group=[],pos=[],paths=[]
  function add(chain){
    assert(Array.isArray(chain))
    if(!chain.length)return
    for(const [k,i] of chain.entries()){
      assert(index(i)&&group[i]===undefined)
      group[i]=paths.length
      pos[i]=k
    }
    paths.push(chain)
  }
  for(const chain of chains)add(chain)
  for(const [i,row] of rows.entries()){
    assert(typeof row.lo==='bigint'&&typeof row.hi==='bigint')
    if(group[i]===undefined)add([i])
  }
  for(const clause of clauses){
    assert(Array.isArray(clause)&&(clause.length===1||clause.length===2))
    for(const t of clause){
      assert(Array.isArray(t)&&t.length===3&&index(t[0])&&
        (t[1]==='le'||t[1]==='ge')&&typeof t[2]==='bigint')
    }
  }
  return {paths,group,pos}
}

// For any earlier lower bound L and later upper bound U, strict order
// requires L-pos(lower) <= U-pos(upper). Within one chain, sweep by
// shifted value at each merge. An auxiliary implication chain represents
// all strictly smaller upper bounds in the right half, in linear space
// per merge level. Lower bounds precede uppers at an equal row position.
function connect(events,graph,imply){
  function merge(start,end){
    if(end-start<2)return events.slice(start,end)
    const mid=start+Math.floor((end-start)/2)
    const left=merge(start,mid),right=merge(mid,end)
    const result=[]
    let i=0,j=0,head
    while(i<left.length||j<right.length){
      if(j===right.length||(i<left.length&&left[i].key<=right[j].key)){
        const x=left[i++]
        if(x.lower&&head!==undefined)imply(x.id,head)
        result.push(x)
      }else{
        const y=right[j++]
        if(!y.lower&&i<left.length){
          const node=graph.length
          assert(node<2**31-2)
          graph.push([],[])
          if(head!==undefined)imply(node,head)
          imply(node,y.id^1)
          head=node
        }
        result.push(y)
      }
    }
    return result
  }
  events.sort((a,b)=>a.pos-b.pos||Number(b.lower)-Number(a.lower))
  merge(0,events.length)
}

// Iterative Kosaraju. The transpose out-neighbours of v are the
// complements of the out-neighbours of its complement.
function components(graph){
  const seen=new Uint8Array(graph.length),order=[],stack=[],offset=[]
  for(let root=0;root<graph.length;root++){
    if(seen[root])continue
    stack.push(root)
    seen[root]=1
    offset.push(0)
    while(stack.length){
      const k=stack.length-1,v=stack[k]
      if(offset[k]===graph[v].length){
        order.push(stack.pop())
        offset.pop()
      }else{
        const w=graph[v][offset[k]++]
        if(!seen[w]){
          seen[w]=1
          stack.push(w)
          offset.push(0)
        }
      }
    }
  }
  let id=0
  const component=new Int32Array(graph.length)
  while(order.length){
    const root=order.pop()
    if(component[root])continue
    component[root]=++id
    stack.push(root)
    while(stack.length){
      const v=stack.pop()
      for(const w of graph[v^1])if(!component[w^1]){
        component[w^1]=id
        stack.push(w^1)
      }
    }
  }
  return component
}

function explain(graph,source,limit){
  const prev=new Int32Array(graph.length).fill(-1),queue=[source]
  prev[source]=source
  for(let i=0;i<queue.length;i++){
    const v=queue[i]
    if(v===(source^1)){
      const result=[]
      for(let j=v;j!==source;j=prev[j])if(j<limit)result.push(j)
      return [...result,source].reverse()
    }
    for(const w of graph[v])if(prev[w]===-1){
      prev[w]=v
      queue.push(w)
    }
  }
  throw Error('Missing implication path')
}

export function solveRanks(model){
  const {paths,group,pos}=layout(model)
  const {rows,clauses}=model
  const low=[],high=[]
  for(const path of paths){
    let owner=path[0]
    for(const i of path){
      const bound=rows[i].lo-BigInt(pos[i])
      if(i===path[0]||bound>low[owner])owner=i
      low[i]=owner===i?bound:low[owner]
      if(low[i]+BigInt(pos[i])>rows[i].hi)return {ok:false,conflict:[owner,i]}
    }
    let upper
    for(let k=path.length-1;k>=0;k--){
      const i=path[k],bound=rows[i].hi-BigInt(k)
      if(upper===undefined||bound<upper)upper=bound
      high[i]=upper
    }
  }
  const limit=2*clauses.length,graph=Array.from({length:limit},()=>[])
  const imply=(a,b)=>{
    graph[a].push(b)
    graph[b^1].push(a^1)
  }
  const events=new Map()
  for(let id=0;id<limit;id++){
    const t=clauses[id>>1][id&1]
    if(!t){imply(id,id^1);continue}
    const [i,op,c]=t,lower=op==='ge',key=c-BigInt(pos[i])
    if(lower?key>high[i]:key<low[i]){imply(id,id^1);continue}
    if(lower?key<=low[i]:key>=high[i])continue
    if(!events.has(group[i]))events.set(group[i],[])
    events.get(group[i]).push({id,key,lower,pos:pos[i]})
  }
  for(const list of events.values())connect(list,graph,imply)
  const component=components(graph)
  const ranks=rows.map(r=>r.lo)
  for(let k=0;k<limit;k+=2){
    if(component[k]===component[k+1]){
      return {ok:false,paths:[explain(graph,k,limit),explain(graph,k+1,limit)]}
    }
    const [i,op,c]=clauses[k>>1][Number(component[k]<component[k+1])]
    if(op==='ge'&&c>ranks[i])ranks[i]=c
  }
  for(const path of paths){
    for(let k=1;k<path.length;k++){
      const i=path[k],prev=ranks[path[k-1]]
      if(ranks[i]<=prev)ranks[i]=prev+1n
    }
  }
  return {ok:true,ranks}
}

// Verify without building the implication graph or running a search.
// All comparisons use the original (unshifted) integer bounds.
export function checkRanks(model,result){
  const {paths,group,pos}=layout(model)
  const {rows,clauses}=model
  if(result.ok===true){
    const r=result.ranks
    assert(Array.isArray(r)&&r.length===rows.length)
    for(const [i,{lo,hi}] of rows.entries())assert(typeof r[i]==='bigint'&&lo<=r[i]&&r[i]<=hi)
    for(const path of paths)for(let i=1;i<path.length;i++)assert(r[path[i-1]]<r[path[i]])
    for(const c of clauses)assert(c.some(([i,op,x])=>op==='le'?r[i]<=x:r[i]>=x))
    return true
  }
  assert.equal(result.ok,false)
  const clash=(i,l,j,h)=>group[i]===group[j]&&pos[i]<=pos[j]&&l+BigInt(pos[j]-pos[i])>h
  if(result.conflict!==undefined){
    assert(Array.isArray(result.conflict)&&result.conflict.length===2)
    for(const i of result.conflict)assert(Number.isInteger(i)&&i>=0&&i<rows.length)
    const [i,j]=result.conflict
    assert(clash(i,rows[i].lo,j,rows[j].hi))
    return true
  }
  const min=[],max=[]
  for(const chain of paths){
    for(let k=0;k<chain.length;k++){
      const i=chain[k],j=chain[chain.length-1-k]
      min[i]=k&&min[chain[k-1]]>=rows[i].lo?min[chain[k-1]]+1n:rows[i].lo
      max[j]=k&&max[chain[chain.length-k]]<=rows[j].hi?max[chain[chain.length-k]]-1n:rows[j].hi
    }
  }
  const bad=t=>!t||(t[1]==='ge'?t[2]>max[t[0]]:t[2]<min[t[0]])
  const p=result.paths
  assert(Array.isArray(p)&&p.length===2)
  for(const path of p){
    assert(Array.isArray(path)&&path.length>=2)
    for(const id of path)assert(Number.isInteger(id)&&id>=0&&id<2*clauses.length)
    assert.equal(path.at(-1),path[0]^1)
    for(let k=1;k<path.length;k++){
      const x=path[k-1],y=path[k]^1
      const a=clauses[x>>1][x&1],b=clauses[y>>1][y&1]
      if(x===y&&bad(a))continue
      assert(a&&b&&a[1]!==b[1])
      const [l,h]=a[1]==='ge'?[a,b]:[b,a]
      assert(clash(l[0],l[2],h[0],h[2]))
    }
  }
  assert.equal(p[0][0],p[1].at(-1))
  return true
}
