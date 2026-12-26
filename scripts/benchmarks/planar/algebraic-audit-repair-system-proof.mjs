// Replay from independently checked original labels and projected points.
// A finite k turns a chord through -2 atan(k), an open interval of one
// turn on which the direction is injective. Consequently every successful
// link forces its other stored value, including when that edge is also
// constrained at its far end.
import {chord,ensure,point} from './algebraic-audit-geometry.mjs'
import {verifyBulge} from './algebraic-audit-repair-bulge-proof.mjs'
import {verifyPairObstruction} from './algebraic-audit-repair-pair.mjs'
import {verifyCycleObstruction} from './algebraic-audit-repair-cycle-proof.mjs'
import {verifyGridOptions,verifySemicircleGap} from './algebraic-audit-repair-grid.mjs'

const last=0x7fefffffffffffffn
function word(value) {
  const view=new DataView(new ArrayBuffer(8))
  view.setFloat64(0,Math.abs(value))
  return view.getBigUint64(0)
}
const close=(a,b)=>word(a)-word(b)<=1n && word(b)-word(a)<=1n
function ticks(k) {
  const w=word(k),e=w>>52n,t=1n<<52n
  return e?(t+w%t)<<(e-1n):w
}

// Break ties within a complete domain by the largest absolute change
// in any bulge. Equal signs let us compare magnitudes in subnormal units.
function cost(assigned,bulges) {
  let peak=0n
  for (const [i,k] of assigned) {
    const d=ticks(k)-ticks(bulges[i])
    if (d>peak) peak=d
    if (-d>peak) peak=-d
  }
  return peak
}

// Reconstruct a radius at the origin. This avoids the generator's
// complex rotation formula and never normalizes by a floating length.
function direction({x,y},k) {
  if (!k) return {x,y}
  const s=chord(point(0n,0n),point(x,y),k)
  return k>0?{x:s.cy,y:-s.cx}:{x:-s.cy,y:s.cx}
}
const agrees=(p,q)=>p.x*q.y===p.y*q.x && p.x*q.x+p.y*q.y>0n
const directed=(h,k)=>h&1?-k:k

function checkTrial({directions,bulges},{seed,links},trial) {
  const {values,step,why}=trial
  ensure(Object.keys(trial).length===3 && Array.isArray(values) &&
    Number.isSafeInteger(step) && step>=0 && step<=links.length &&
    (why===null)===(step===links.length),'invalid repair trial')
  const assigned=new Map()
  let near=true
  function assign(e) {
    const old=bulges[e],k=values[assigned.size]
    ensure(Number.isFinite(k) && Math.sign(old)===Math.sign(k),'repair changed edge type or turn')
    if (!close(old,k)) near=false
    assigned.set(e,k)
  }
  assign(seed)
  for (let i=0;i<links.length;i++) {
    const [h,j]=links[i],e=j>>1,d=directions[j]
    ensure(assigned.has(h>>1),'unforced repair step')
    const target=direction(directions[h],directed(h,assigned.get(h>>1)))
    if (i===step) {
      if (assigned.has(e) || !d.turn) {
        const k=assigned.get(e)??0
        ensure(Object.keys(why).length===1 && why.kind===(d.turn?'cycle conflict':'fixed line') &&
          !agrees(target,direction(d,directed(j,k))),'false repair conflict')
      } else {
        verifyBulge(d,target,d.turn,why)
        ensure(why.kind!=='exact','feasible repair declared impossible')
      }
      break
    }
    if (!assigned.has(e)) assign(e)
    const actual=direction(d,directed(j,assigned.get(e)))
    ensure(agrees(target,actual),'repair violates a forced direction')
  }
  ensure(assigned.size===values.length,'extra repair assignment')
  return {assigned,near}
}

function checkComponent(system,component,record) {
  const {seed,links}=component,k=system.bulges[seed]
  ensure(record.seed===seed,'wrong repair anchor')
  if (Object.hasOwn(record,'cycle')) {
    ensure(k && Object.keys(record).length===2,'invalid repair cycle')
    verifyCycleObstruction(system.directions,links,record.cycle)
    return {status:'impossible',reason:record.cycle.kind}
  }
  if (Object.hasOwn(record,'proof')) {
    const {step,proof}=record
    ensure(k && Object.keys(record).length===3 && Number.isSafeInteger(step) && links[step],
      'invalid repair pair')
    const [h,j]=links[step]
    verifyPairObstruction(system.directions[h],system.directions[j],proof)
    return {status:'impossible',reason:proof.kind}
  }

  const {trials}=record
  const complete=Object.hasOwn(record,'grid')
  const bounded=Object.hasOwn(record,'gap')
  const anchors=[]
  if (bounded) {
    const [h,j]=links[0]
    ensure(!complete && k && (h>>1)===seed,'unrelated repair gap')
    verifySemicircleGap(system.directions[h],system.directions[j],record.gap)
  }
  if (complete) {
    const [h,j]=links[0]
    ensure(k && (h>>1)===seed,'unrelated repair grid')
    verifyGridOptions(system.directions[h],system.directions[j],record.grid)
    anchors.push(...record.grid.values.map(word))
  } else {
    const center=word(k)
    anchors.push(center)
    if (k && center>1n) anchors.push(center-1n)
    if (k && center<last) anchors.push(center+1n)
  }
  ensure(Object.keys(record).length===(complete || bounded?3:2) && Array.isArray(trials) &&
    trials.length===anchors.length,'incomplete repair trials')
  let candidate
  for (const [i,trial] of trials.entries()) {
    const {assigned,near}=checkTrial(system,component,trial)
    ensure(word(assigned.get(seed))===anchors[i],'missing repair anchor')
    if (trial.why!==null) continue
    const status=near?'adjacent':'wider'
    if (!candidate || near && candidate.status==='wider' ||
      complete && status===candidate.status &&
      cost(assigned,system.bulges)<cost(candidate.assigned,system.bulges))
      candidate={status,assigned}
  }
  if (candidate) return candidate
  if (complete) return {status:'impossible',reason:'dyadic grid'}
  // A line fixes the entire component. A free arc seed was only tried
  // at the nearest value and its immediate finite, same-sign neighbors.
  return k?{status:'unresolved'}:{status:'impossible',reason:trials[0].why.kind}
}

export function verifySystem(system,records) {
  const {components,bulges}=system
  ensure(Array.isArray(records) && records.length===components.length,'repair component count')
  const counts={impossible:0,unresolved:0,wider:0,adjacent:0},reasons={},changes=[]
  for (const [i,component] of components.entries()) {
    const {status,reason,assigned}=checkComponent(system,component,records[i])
    counts[status]++
    if (reason) reasons[reason]=(reasons[reason]??0)+1
    if (assigned) for (const [edge,bulge] of assigned) if (bulges[edge]!==bulge)
      changes.push({edge,bulge})
  }
  const status=Object.keys(counts).find(key=>counts[key])??'unchanged'
  return {status,counts,reasons,changes:counts.impossible || counts.unresolved?null:
    changes.sort((a,b)=>a.edge-b.edge)}
}
