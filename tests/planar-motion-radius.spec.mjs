import test from 'node:test'
import assert from 'node:assert/strict'
import { AngularCuts } from '../packages/kjdraw-sdk/src/geometry/angular-cuts.js'
import { checkSourceMotion } from '../packages/kjdraw-sdk/src/geometry/network-motion.js'
import { witnessHalfAngleInterval } from '../packages/kjdraw-sdk/src/geometry/angular-interval.js'

const quarter = 884279719003555n * 18n << 1074n
function fixture(endAngle = 0.3) {
  const owner = new AngularCuts(0, 96, 0n, 0n, 1n)
  const [trim] = owner.split(0, 0, endAngle, false)
  const curves = [{center:[0,0,0], radius:1, startAngle:0, endAngle, clockwise:false}]
  const check = () => checkSourceMotion(curves, 0, [{ring:0, trim}])
  check()
  return {owner,trim,check}
}

test('motion radius uses the working precision before evidence is emitted', () => {
  for (const theta of [0.3, 0.45, Math.PI / 8, 0.78]) {
    const {owner,trim,check} = fixture(theta)
    const read = owner.motionBounds.bind(owner)
    owner.motionBounds = p => {
      const b = read(p)
      return b && {...b, bits:192}
    }
    owner.proxyBits = p => owner.motionBounds(p)?.bits
    assert.equal(owner.proxyBits(trim.end),192)
    assert.equal(owner.evidence(p => Number(p === trim.end))[0].bits,96)
    assert.throws(check, /motion displacement exceeds search radius/)
  }
})

// Isolate the independent displacement check with an intentionally wide
// abscissa interval. No change to the source, angle or reported precision.
function isolated() {
  const {owner,trim,check} = fixture()
  const b = owner.motionBounds(trim.end)
  const low = {a:0n,b:0n,r:0n,w:1n}
  owner.motionBounds = p => p === trim.end ? {...b,low,high:{...low,a:1n}} : undefined
  return {trim,check}
}

test('a point inside the abscissa enclosure must still lie on its circle', () => {
  const {trim,check} = isolated()
  trim.end = {...trim.end, x:3n, y:1n, w:4n}
  assert.throws(check, /off-circle motion proxy/)
})

test('both endpoints of the displacement interval are closed at four grid units', () => {
  const {trim,check} = isolated()
  const {lo,hi} = witnessHalfAngleInterval(trim.toPhase,quarter,96)
  const d = 1n << 96n
  for (const n of [hi-4n,lo+4n,hi-5n,lo+5n]) {
    trim.end = {...trim.end,x:(d-n)*(d+n),y:2n*n*d,w:d*d+n*n}
    if (n === hi-4n || n === lo+4n) check()
    else assert.throws(check, /motion displacement exceeds search radius/)
  }
})
