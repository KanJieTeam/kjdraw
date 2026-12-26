// Optional metrics on placements that passed the independent archive
// replay. Each interval is compared to its own lower endpoint. A zero
// lower bound with nonzero width has no finite relative guarantee.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {refineOriginal,replayOriginal} from './algebraic-audit-sweep-original.mjs'

function units({mantissa,exponent}) {
  assert.ok(Number.isSafeInteger(exponent) && exponent>=-8192 && exponent<=8192)
  return BigInt(mantissa)<<BigInt(8192+exponent)
}

export function gapSummary(rows) {
  let worst=null,peak=0n,base=1n,exact=0,unbounded=0,over100ppm=0,over1ppm=0
  for (const {suite,id,lower,upper} of rows) {
    const lo=units(lower),width=units(upper)-lo
    assert.ok(lo>=0n && width>=0n,'invalid distance bracket')
    if (!width) { exact++; continue }
    if (!lo) unbounded++
    if (width*10000n>lo) over100ppm++
    if (width*1000000n>lo) over1ppm++
    if (width*base>peak*lo) {
      peak=width
      base=lo
      const ppmCeiling=lo?String((width*1000000n+lo-1n)/lo):null
      worst={suite,id,lower,upper,ppmCeiling}
    }
  }
  return {drawings:rows.length,exact,unbounded,over100ppm,over1ppm,worst}
}

// Cases include both the automatic and the supplement placements. Only
// the refinements need a second replay here. Bind every outcome to the
// suite and id even if the original frame was not representable.
export function measureAccuracy(cases) {
  const before=[],after=[],hash=createHash('sha256')
  let direct=0,trace=0,thousandfold=0
  for (const {suite,id,raw,graph,closed,proof,interval} of cases) {
    if (interval.trace) trace++
    const {lower,upper}=interval
    before.push({suite,id,lower,upper})
    const drift=proof.result.drift
    const args=[raw,graph,proof,interval]
    let record=null
    if (units(drift.upper)>units(drift.extra)) {
      const trial=refineOriginal(...args,{closed})
      if (trial) {
        record=replayOriginal(...args,JSON.parse(JSON.stringify(trial)),{closed})
        direct++
        const old=units(upper)-units(lower),now=units(record.upper)-units(record.lower)
        assert.ok(now>=0n && now<old,'invalid refinement width')
        if (1000n*now<=old) thousandfold++
      }
    }
    hash.update(JSON.stringify({suite,id,lower,upper,record})+'\n')
    after.push({suite,id,lower:record?.lower??lower,upper:record?.upper??upper})
  }
  return {trace,direct,thousandfold,before:gapSummary(before),after:gapSummary(after),
    sha256:hash.digest('hex')}
}
