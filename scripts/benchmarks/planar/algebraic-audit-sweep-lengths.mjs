// Choose strictly positive lengths for given primitive integer chord
// directions. A face walk gives two homogeneous equations on lengths.
// Real projections guide the search. Only an exact integer combination
// is used to place vertices, and all walk sums are checked again.
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
const subtract=(a,b,q)=>a.map((x,i)=>x-q*b[i])
const abs=x=>x<0n?-x:x

function orthogonal(vectors) {
  const axes=[],factors=[]
  for (const source of vectors) {
    let v=source
    const row=[]
    for (const q of axes) {
      const c=dot(v,q)
      row.push(c)
      v=subtract(v,q,c)
    }
    const norm=Math.sqrt(dot(v,v))
    if (!(norm>1e-10)) continue
    axes.push(v.map(x=>x/norm))
    factors.push([...row,norm])
  }
  return {axes,factors}
}

// Work in actual Euclidean lengths while projecting. Relax the minimum
// length as needed. A failed search is never an infeasibility claim.
function proposal(rows,weights,target) {
  const {axes}=orthogonal(rows.map(row=>row.map((x,j)=>Number(x)/weights[j])))
  if (axes.length>=target.length) return null
  const span=Math.max(...target)
  if (!(span>0 && Number.isFinite(span))) return null
  let v=target.map(x=>x/span)
  for (let i=0;i<48;i++) {
    for (const q of axes) v=subtract(v,q,dot(v,q))
    if (v.every(x=>x>0.0005)) return v
    const floor=i<24?0.08:0.015
    v=v.map(x=>Math.max(floor,x))
  }
  return null
}

function rounded(a,b) {
  const n=(2n*abs(a)+abs(b))/(2n*abs(b))
  return (a<0n)===(b<0n)?n:-n
}

// Positive metric weights are squared chord norms. Shortening a basis
// vector by a whole multiple of another does not change its integer span.
function shorten(basis,weights,passes) {
  function inner(a,b) {
    let total=0n
    for (let i=0;i<a.length;i++) total+=a[i]*b[i]*weights[i]
    return total
  }
  const norms=new Map(basis.map(b=>[b,inner(b,b)]))
  for (let pass=0;pass<passes;pass++) {
    basis.sort((a,b)=>Number(norms.get(a)>norms.get(b))-Number(norms.get(a)<norms.get(b)))
    let changed=false
    for (let i=1;i<basis.length;i++) for (let j=i-1;j>=0;j--) {
      const a=basis[i],b=basis[j],p=inner(a,b),q=norms.get(b)
      if (2n*abs(p)<=q) continue
      const v=subtract(a,b,rounded(p,q))
      basis[i]=v
      norms.set(v,inner(v,v))
      changed=true
    }
    if (!changed) break
  }
}

// Intersect with one walk equation at a time. Euclidean column
// operations send its coefficients to (0,...,0,gcd); dropping the
// nonzero column then preserves all integral solutions of that row.
function integralBasis(rows,weights) {
  const basis=weights.map((_,i)=>weights.map((_,j)=>i===j?1n:0n))
  for (const row of rows) {
    const coeff=basis.map(b=>row.reduce((s,x,i)=>s+x*b[i],0n))
    for (;;) {
      let pivot=-1
      for (let i=0;i<coeff.length;i++)
        if (coeff[i] && (pivot<0 || abs(coeff[i])<abs(coeff[pivot]))) pivot=i
      if (pivot===-1) break
      let more=false
      for (let j=0;j<coeff.length;j++) if (j!==pivot && coeff[j]) {
        const m=rounded(coeff[j],coeff[pivot])
        coeff[j]-=m*coeff[pivot]
        basis[j]=subtract(basis[j],basis[pivot],m)
        more=true
      }
      if (!more) {
        basis.splice(pivot,1)
        break
      }
    }
    if (!basis.length || basis.some(b=>b.some(x=>abs(x)>1n<<240n))) return null
    shorten(basis,weights,2)
  }
  shorten(basis,weights,12)
  return basis
}

export function* chordLengths(directions,walks,target,compact=false) {
  const n=directions.length
  if (!n || n>64 || n!==target.length ||
      directions.some(([x,y])=>!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !x&&!y))
    return
  const weights=directions.map(([x,y])=>BigInt(x)**2n+BigInt(y)**2n)
  const norms=weights.map(w=>Math.sqrt(Number(w)))
  const rows=[]
  for (const walk of walks) for (let d=0;d<2;d++) {
    const row=Array(n).fill(0n)
    for (const h of walk) {
      const j=h>>1
      row[j]+=(h%2?-1n:1n)*BigInt(directions[j][d])
    }
    if (row.some(Boolean)) rows.push(row)
  }
  // Fewer than n-1 rows cannot force one unique ratio. Only then
  // may we skip integer elimination after a failed metric proposal.
  const determined=rows.length>=n-1
  let desired=determined?null:proposal(rows,norms,target)
  if (!determined && !desired) return
  const basis=integralBasis(rows,weights)
  if (!basis) return
  // With a single degree of freedom no fitting is needed. Use the
  // primitive positive solution even if its scale exceeds the last grid.
  function check(lengths) {
    if (rows.some(row=>row.reduce((s,x,i)=>s+x*lengths[i],0n)))
      throw Error('open integer chord walk')
    return lengths
  }
  if (basis.length===1) {
    const lengths=basis[0][0]<0n?basis[0].map(x=>-x):basis[0]
    if (lengths.every(x=>x>0n)) yield check(lengths)
    return
  }
  desired??=proposal(rows,norms,target)
  if (!desired) return
  const {axes,factors}=orthogonal(basis.map(b=>b.map((x,i)=>Number(x)*norms[i])))
  if (axes.length!==basis.length) return
  const grids=[[0.01,[24,34,43,48]]]
  if (compact) grids.push([0.32,[16,20,24,29,34,39,43,48,51]])
  // A coarser approximation can free bits for a remote translation
  // but distort the drawing. Retain both for the final exact comparison.
  for (const [tolerance,steps] of grids) for (const bits of steps) {
    const lengths=Array(n).fill(0n)
    const residual=axes.map(q=>dot(desired,q)*2**bits)
    for (let j=basis.length-1;j>=0;j--) {
      const k=Math.round(residual[j]/factors[j][j])
      if (!Number.isSafeInteger(k)) return
      for (let i=0;i<j;i++) residual[i]-=k*factors[j][i]
      for (let i=0;i<n;i++) lengths[i]+=BigInt(k)*basis[j][i]
    }
    if (lengths.some((x,i)=>x<=0n || Math.abs(Number(x)*norms[i]/2**bits-desired[i])>
        tolerance*desired[i])) continue
    yield check(lengths)
    break
  }
}
