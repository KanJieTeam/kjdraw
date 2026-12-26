// Geometric bounds on the relaxed problem, allowing arbitrary
// binary64 bulges, either turn and optionally a straight replacement.
// Preserve vertex incidence, signed tangent classes and embedding.
import {binary} from './algebraic-audit-geometry.mjs'
import {neighbor} from './algebraic-audit-recovery-contact.mjs'

// At most 36 significant bits suffice for a conservative length.
// Enclose each coordinate difference before taking a Euclidean norm.
// The checker uses direct comparisons of two quadratic radicals.
function root(n) {
  if (n<2n) return n
  let x=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  while (true) {
    const y=(x+n/x)>>1n
    if (y>=x) return x
    x=y
  }
}

const abs=n=>n<0n?-n:n
function short(n,e) {
  if (!n) return {mantissa:'0',exponent:0}
  const shift=Math.max(0,n.toString(2).length-36)
  const m=n>>BigInt(shift),d=m&-m
  return {mantissa:String(m/d),exponent:e+shift+d.toString(2).length-1}
}

function length(graph,i) {
  const {from,to}=graph.edges[i]
  const read=id=>Object.fromEntries(['x','y','u','v','w','r'].map(k=>[k,BigInt(graph.points[id][k])]))
  const p=read(from),q=read(to),w=p.w*q.w
  for (let bits=96;bits<=12288;bits*=2) {
    const shift=BigInt(bits),a=root(p.r<<(2n*shift)),b=root(q.r<<(2n*shift))
    function delta(x,u) {
      const t=p[u]*q.w,s=q[u]*p.w
      const n=abs(((p[x]*q.w-q[x]*p.w)<<shift)+t*a-s*b)
      const tail=(p.r?abs(t):0n)+(q.r?abs(s):0n)
      return n>tail?(n-tail)/w:0n
    }
    const x=delta('x','u'),y=delta('y','v')
    const lower=root(x*x+y*y)
    if (lower>=1n<<40n) return short(lower,graph.exponent-bits)
  }
  return short(0n,0)
}

// Enclose the absolute bulge by its two finite neighbors, including
// the cell that rounds to zero. Preserve small positive lower bounds.
const B=1n<<1074n
function ticks(x) {
  const [n,e]=binary(x)
  return n<<BigInt(e+1074)
}
function normalized(row,exp) {
  const {chord,bulge,tip}=row
  const L=BigInt(chord.mantissa)<<BigInt(chord.exponent-exp)
  const lo=bulge?ticks(neighbor(Math.abs(bulge),-1)):0n
  const hi=ticks(neighbor(Math.abs(bulge),1))
  let error=0n
  if (tip) {
    const [n,k]=binary(tip.radius)
    const shift=BigInt(k+3-tip.bits-exp)
    error=shift>=0n?n<<shift:(n+(1n<<-shift)-1n)>>-shift
  }
  let line=lo*L/(4n*B)-error
  if (tip && L>2n*error) {
    // For a minute sweep the proxy displacement can dwarf its
    // sagitta. Instead bound the TRUE sagitta by chord^2/(8R).
    const [n,k]=binary(tip.radius)
    const d=L-2n*error
    const direct=((d*d)<<BigInt(exp-k))/(16n*n)
    if (direct>line) line=direct
  }
  return {L,error,line,hi}
}

// Without changing sign or flattening an arc, positive dyadic
// magnitudes can never close an even smooth ring of at least four
// atoms. For a non-vacuous distance bound let signs change and let
// arcs become lines. Then at least one of these cases must hold:
//   one line, one magnitude >=2, or at least two semicircles.
// Compute three separate lower bounds. The weakest applies to all.
export function sweepBound(raw,graph,network,base,path) {
  const tips=new Map(network.correspondence.edges.map(({edge,tip})=>[edge,network.angles[tip]]))
  const rows=path.map(h=>{
    const i=h>>1,a=tips.get(i)
    const tip=a?{radius:raw[a.source].radius,bits:a.evidence.bits}:null
    return {chord:length(graph,i),bulge:base.bulges[i],tip}
  })
  if (rows.some(b=>Math.abs(b.bulge)>1)) return null
  const chords=rows.map(r=>r.chord)
  const top=Math.max(...chords.map(({mantissa,exponent})=>
    mantissa==='0'?-Infinity:exponent+BigInt(mantissa).toString(2).length))
  if (!Number.isFinite(top)) return null
  const exponent=top-320
  const scaled=rows.map(r=>normalized(r,exponent))
  const compare=(a,b)=>Number(a>b)-Number(a<b)
  const line=scaled.map(r=>r.line).sort(compare)[0]
  const major=scaled.map(({L,error,hi})=>(8n*B-5n*hi)*L/(36n*B)-error).sort(compare)[0]
  const halves=scaled.map(({L,error,hi})=>
    (root(hi*hi+8n*B*B)-3n*hi)*L/(16n*B)-error).sort(compare)[1]
  function bound(n) {
    // Leave a strict gap even if division and truncation were exact.
    return n>1n?short(n-1n,exponent):null
  }
  const lower=bound([line,major,halves].sort(compare)[0])
  const circular=bound([major,halves].sort(compare)[0])
  return circular?{chords,lower,circular}:null
}
