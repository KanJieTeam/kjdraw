// Offline audit for synthetic positive-Z LINE / CIRCLE / ARC exchanges.
// Entity order in the file is immaterial. Both graph previews must have
// been requested in ascending numeric handle order.
import {isDeepStrictEqual} from 'node:util'
import {readExchangeTags} from './algebraic-audit-exchange-tags.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {ensure,binary} from './algebraic-audit-geometry.mjs'
import {verifyDisks} from './algebraic-audit-disk-proof.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'
import {verifyOrder} from './algebraic-audit-order-proof.mjs'
import {verifyRotation} from './algebraic-audit-rotation-proof.mjs'
import {verifySections} from './algebraic-audit-section-proof.mjs'
import {verifyCorrespondence} from './algebraic-audit-correspondence-proof.mjs'
import {matchSubdivision} from './algebraic-audit-exchange-map.mjs'

function ticks(x) {
  const [n,e]=binary(x)
  return n<<BigInt(e+1074)
}
const R=ticks(2*Math.PI),D=ticks(360)

// The preview may omit small octant hints. Prove exact equality of the
// two turn fractions before accepting an omitted field. Never infer an
// angle from the subject's preview, even for two equal rounded radians.
function previewInput({type,raw},source) {
  if (type!=='ARC') return raw
  const row={...raw}
  for (const name of ['startAngle','endAngle']) {
    const field=name+'Degrees',d=raw[field]
    if (!Object.hasOwn(source,field) && Math.abs(d)<=360 && d%45===0 &&
        ticks(d)*R===ticks(row[name])*D) delete row[field]
  }
  return row
}

function check(raw,g,options) {
  const network=auditNetwork(raw,g,options)
  verifyDisks(network.angles)
  verifyDisplacement(raw,g,network,options)
  verifyOrder(raw,g,network)
  verifyRotation(raw,g,network)
  verifySections(raw,g,network)
  verifyCorrespondence(raw,g,network)
  return network
}

function preview(rows,g,options) {
  return check(rows.map((row,i)=>previewInput(row,g.sources[i])),g,options)
}

// Compare decoded binary64 values, allowing the two encodings of zero.
// A complete turn added to either tag is still a provenance change.
function sameShape(a,b,reverse=false) {
  return a.handle===b.handle && a.type===b.type &&
    (a.type==='LINE' ? Array.isArray(a.raw) && a.raw.length===5 && a.raw.every((x,i)=>x===b.raw[i]) :
      ('startAngle' in a.raw)===(a.type==='ARC') && a.raw.radius===b.raw.radius &&
      a.raw.clockwise===(reverse?!b.raw.clockwise:b.raw.clockwise) &&
      a.raw.center.length===3 && a.raw.center.every((x,i)=>x===b.raw.center[i]))
}
export function auditExchange(sourceText,outputText,graph,{degreeMode}={}) {
  const options={degreeMode}
  const rows=readExchangeTags(sourceText,options),out=readExchangeTags(outputText,options)
  ensure(rows.length===out.length,'DXF entity count mismatch')
  for (const [i,row] of rows.entries()) {
    ensure(sameShape(row,out[i]),'DXF geometry or handle mismatch')
    if (row.type==='ARC') for (const name of ['startAngleDegrees','endAngleDegrees'])
      ensure(row.raw[name]===out[i].raw[name],'DXF degree tag mismatch')
  }
  return graph===undefined?{entities:rows.length}:{entities:rows.length,network:preview(rows,graph,options)}
}

// For a programmatically created or edited arc the initial phase may
// only exist in radians. Supply the independent pre-export records
// [{handle,type,raw}] and both previews. Only unannotated endpoints may
// change phase. DXF stores clockwise arcs with their endpoints exchanged.
// The subdivision certificate measures their actual drift.
export function auditArcExport(rows,outputText,before,after,{degreeMode}={}) {
  const options={degreeMode}
  const out=readExchangeTags(outputText,options)
  ensure(Array.isArray(rows) && rows.length===out.length,'DXF entity count mismatch')
  for (const [i,row] of rows.entries()) {
    const reverse=row.type==='ARC' && row.raw.clockwise
    ensure(sameShape(row,out[i],reverse),'DXF geometry or handle mismatch')
    const fields=['startAngleDegrees','endAngleDegrees']
    if (row.type==='ARC') for (const [k,name] of fields.entries())
      if (Object.hasOwn(row.raw,name))
        ensure(row.raw[name]===out[i].raw[fields[reverse?1-k:k]],'DXF degree tag mismatch')
  }
  const a=check(rows.map(row=>row.raw),before,options),b=preview(out,after,options)
  const map=matchSubdivision(rows,before,after,a,b)
  return {entities:rows.length,map}
}

export function replayArcExport(rows,outputText,before,after,proof,options) {
  const result=auditArcExport(rows,outputText,before,after,options)
  ensure(isDeepStrictEqual(result,proof),'DXF subdivision evidence mismatch')
  return result
}
