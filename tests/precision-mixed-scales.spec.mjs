import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as sdk from '../packages/kjdraw-sdk/src/index.js'

// Use the shipped binary directly, leaving the public SDK on the JS reference path.
const asset = new URL('../web/public/kjcore/kjcore.wasm', import.meta.url)
const { instance } = await WebAssembly.instantiate(await readFile(asset))
const wasm = sdk.createWasmGeometryBackend(instance)
assert.equal(typeof instance.exports.orientation_2d_with_tolerance, 'function')
assert.equal(wasm.abi, sdk.KJCORE_WASM_ABI)
assert.equal(wasm.authoritative, true)
assert.equal(sdk.getGeometryBackendStatus().mode, 'reference')

const H = 2 ** 1020
const u = Number.MIN_VALUE
const w = H * u // 2^-54
const r = 2 ** -27 // r² = w
const origin = [0, 0]
const margin = absolute => ({ tolerance: new sdk.KJTolerance({ absolute, relative: u }) })
const tight = margin(u)

// Deep strict equality also checks signed zeros, root order and parameter counts.
function check(op, args, expected) {
  const actual = { JS: sdk[op](...args), WASM: wasm[op](...args) }
  assert.deepEqual(actual, { JS: expected, WASM: expected })
}

function rejects(op, args, message) {
  for (const api of [sdk, wasm]) {
    assert.throws(() => api[op](...args), { name: 'KJValidationError', message })
  }
}

const points = (values, parametersA = [], parametersB = []) => ({
  kind: values.length ? 'point' : 'none',
  points: values,
  parametersA,
  parametersB,
})

function circles(a, ra, b, rb, expected, options) {
  check('intersectCircleCircle2', [a, ra, b, rb, options], points(expected))
  // The first root is left of the directed line of centers.
  check('intersectCircleCircle2', [b, rb, a, ra, options], points([...expected].reverse()))
}

const along = t => [5 * t, 12 * t]

test('line-circle: an overflowing direction preserves the order of a subnormal chord', () => {
  // Center = (10,24)u + 3(-12,5)u. The foot is along(2u), the distance
  // is 39u and the half-chord is 52u. Both parameters round to 1/2.
  const center = [-26 * u, 39 * u]
  for (const sign of [1, -1]) {
    const line = [along(-sign * H), along(sign * H)]
    const ends = [along((2 - 4 * sign) * u), along((2 + 4 * sign) * u)]
    check('intersectLineCircle2', [...line, center, 65 * u], points(ends, [0.5, 0.5]))
    check('intersectLineCircle2', [...line, center, 39 * u], points([along(2 * u)], [0.5]))
    check('intersectLineCircle2', [...line, center, 38 * u], points([]))
  }
})

test('line-circle: cancellation at a huge circle gives negative zero in both coordinates', () => {
  // On y=x the roots satisfy 2x² + 2(H-u)x + u² = 0. The near root is
  // -u²/(H-u+sqrt((H-u)²-2u²)), strictly between -u/2 and 0.
  const args = [origin, [H, H], [-H, u], H]
  check('intersectLineCircle2', [...args, tight], points([[-0, -0]], [-0]))
  check('intersectLineCircle2', [...args, { mode: 'line', ...tight }],
    points([[-H, -H], [-0, -0]], [-1, -0]))
})

test('line-circle: a radical straddles the ray limit while both lower roots round to -u', () => {
  // Center = along(su) + (-12,5)u. The roots are (su ± sqrt(w²-u²))/H.
  // 0 < w-sqrt(w²-u²) < u, so only s=-1 puts the lower root below -u.
  const both = points([along(-w), along(w)], [-u, u])
  for (const s of [-1, 1]) {
    const center = [(5 * s - 12) * u, (12 * s + 5) * u]
    const args = [origin, along(H), center, 13 * w]
    check('intersectLineCircle2', [...args, { mode: 'line', ...tight }], both)
    for (const mode of ['ray', 'segment']) {
      check('intersectLineCircle2', [...args, { mode, ...tight }],
        s < 0 ? points([along(w)], [u]) : both)
    }
  }
})

test('line-circle: a subnormal diameter at a remote center collapses to one rounded point', () => {
  // The offsets ±u(5,12)/13 are below half an ULP of both center coordinates.
  rejects('intersectLineCircle2', [origin, along(H), along(H / 2), u], /distinct finite points/)
})

test('circle-circle: two huge circles retain the sign of a fourth-order displacement', () => {
  // Put t=-y. Subtraction gives x=(1+u/H)t+u²/(2H). The quadratic
  // x²+t²-2Ht has signs +,-,-,+ at 0, u²/H, H-2u, H respectively.
  // At the small root 0<x<2u²/H, hence 0<t=x²/(2H-t)<4u⁴/H³.
  // At the other root both x and t are within 2u of H.
  circles([H, u], H, [0, -H], H, [[H, -H], [0, -0]], tight)
})

test('circle-circle: an oblique unit subnormal radius retains the chord orientation', () => {
  // The chord foot is u²/(26H) from the origin. Its endpoints differ from
  // ±(-12,5)u/13 by less than u²/H, preserving the sign of each rounded zero.
  circles(along(-H), 13 * H, origin, u, [[-u, 0], [u, -0]])
  circles(along(-H), 13 * H, along(u), 13 * u, [origin])
  circles(along(-H), 13 * H, along(-u), 13 * u, [origin])
})

test('circle-circle: a subnormal shift opens a normal chord at apparent tangency', () => {
  // For centers (su,0), (2H,3u), h² = s*w - (s²+9)u²/4.
  // At s=1 the height rounds to r. The midpoint y=1.5u and the tilt
  // (< 2u/H radians) move neither ±r nor the rounded x=H.
  circles([u, 0], H, [2 * H, 3 * u], H, [[H, r], [H, -r]], tight)
  // At s=0 both the gap and |h| fit the relative tolerance. Tie to even.
  circles(origin, H, [2 * H, 3 * u], H, [[H, 2 * u]], tight)
})

test('circle-circle: a negative chord square tests the unrounded imaginary height', () => {
  // At s=-1 the gap is below 2u, but |h|² = r² + 5u²/2 exceeds r².
  const a = [-u, 0], b = [2 * H, 3 * u]
  circles(a, H, b, H, [], margin(r))
  circles(a, H, b, H, [[H, 2 * u]], margin(r * (1 + Number.EPSILON)))
})

test('circle-circle: an oblique chord at a remote center has indistinguishable endpoints', () => {
  // The small center lies on the large circle. Every point of the small
  // circle rounds to that center, although the exact chord is nonzero.
  rejects('intersectCircleCircle2', [origin, 13 * H, along(H), u], /distinct finite points/)
})

test('orientation: adjacent subnormal steps bracket the default absolute tolerance', () => {
  // det((5,12)H, (2,5)q) = Hq. The length product is 13 sqrt(29) Hq < 1.
  // Dividing by w is an exact power-of-two scaling of the binary64 tolerance.
  const n = Math.floor(1e-9 / w)
  for (const [q, sign] of [[n * u, 0], [(n + 1) * u, 1]]) {
    const c = [2 * q, 5 * q]
    check('orientation2', [origin, along(H), c], sign)
    check('orientation2', [origin, c, along(H)], sign ? -1 : 0)
  }
})

test('orientation: an area correction of u² matters only at the nearby origins', () => {
  // det(B-A,C-A) = -w + s*u². At A the relative threshold is about
  // 169H²u. At B and C it is below w, leaving the inclusive absolute bound.
  const a = along(H)
  for (const s of [-1, 0, 1]) {
    const b = along(s * u), c = [(5 * s + 2) * u, (12 * s + 5) * u]
    check('orientation2', [a, b, c, margin(w)], 0)
    check('orientation2', [b, c, a, margin(w)], s < 0 ? -1 : 0)
    check('orientation2', [c, a, b, margin(w)], s < 0 ? -1 : 0)
    check('orientation2', [b, c, a, tight], -1)
  }
})

test('orientation: a tiny transverse component crosses the relative threshold', () => {
  // Divide the squared comparison by u². Compare (H-s)² with
  // (H²+s²u²)(1+u²), strictly between H² and H²+1.
  for (const s of [-1, 0, 1]) {
    const b = [H, s * u], c = [1, u]
    check('orientation2', [origin, b, c, tight], s < 0 ? 1 : 0)
    check('orientation2', [origin, c, b, tight], s < 0 ? -1 : 0)
  }
})

test('line-line: opposite remote endpoints split a subnormal rounding midpoint', () => {
  // x=y=3u/(2+3su/H), strictly below or above 1.5u. The parameter on
  // B is x/(sH), so its signed zero cannot be used to reconstruct the point.
  const a = [[-H, -H], [H, H]]
  for (const s of [1, -1]) {
    const b = [[0, 3 * u], [s * H, -s * H]]
    const x = s > 0 ? u : 2 * u
    const t = s > 0 ? 0 : -0
    check('intersectLineLine2', [...a, ...b, tight], points([[x, x]], [0.5], [t]))
    check('intersectLineLine2', [...b, ...a, tight], points([[x, x]], [t], [0.5]))
  }
})

test('line-line: domain clipping distinguishes crossings with identical rounded outputs', () => {
  // The midpoint of B lies on A at t = -u + su/(2H). The lower limit
  // for both a ray and a segment is -u, including equality.
  const a = [origin, [H, H]]
  const hit = points([[-w, -w]], [-u], [0.5])
  for (const s of [-1, 0, 1]) {
    const b = [[s * u, -2 * w], [-2 * w, s * u]]
    check('intersectLineLine2', [...a, ...b, { modeA: 'line', ...tight }], hit)
    check('intersectLineLine2', [...a, ...b, tight], s < 0 ? points([]) : hit)
    check('intersectLineLine2', [...b, ...a, { modeB: 'ray', ...tight }],
      s < 0 ? points([]) : points([[-w, -w]], [0.5], [-u]))
  }
})

test('line-line: a subnormal component lifts a short direction above degeneracy', () => {
  const v = 2 ** -537
  const a = [[-H, H], [H, -H]]
  // |B|² = v² + u² > u. At x=-y, y = ±u/(2(1±u/v)), on different
  // sides of the half-unit in magnitude. Both parameters round to 1/2.
  const start = [-v / 2, 0]
  check('intersectLineLine2', [...a, start, [v / 2, u], tight], points([[-0, 0]], [0.5], [0.5]))
  check('intersectLineLine2', [...a, start, [v / 2, -u], tight], points([[u, -u]], [0.5], [0.5]))
  // Equal y components give exactly v² = u, still degenerate.
  rejects('intersectLineLine2', [...a, [-v / 2, u], [v / 2, u], tight],
    /non-zero directions|degenerate direction/)
})

test('line-line: the relative parallel test selects a projection or an exact endpoint', () => {
  // |det| = Hu for either offset. The relative threshold squared is
  // (Hu)²(1-2su+2u²). For s=-1 both ends align and project onto A.
  const a = [origin, [H, H]], end = [0.5, 0.5]
  check('intersectLineLine2', [...a, [0, -u], end, tight], {
    kind: 'overlap', points: [origin, end], parametersA: [0, 0.5 / H], parametersB: [],
  })
  check('intersectLineLine2', [...a, [0, u], end, tight], points([end], [0.5 / H], [1]))
})

test('line-line: collinear spans straddle the minimum parameter tolerance', () => {
  // The span (w-su)/(H-su) rounds to u for both signs, but exceeds u
  // only for s=-1. The overlap convention reports only A parameters.
  const at = x => [x, 2 * x]
  const span = x => [at(x), at(H), at(x), at(w), tight]
  check('intersectLineLine2', span(u), points([at(u)], [0]))
  check('intersectLineLine2', span(-u), {
    kind: 'overlap', points: [at(-u), at(w)], parametersA: [0, u], parametersB: [],
  })
})

test('line-circle: a subnormal offset keeps the ray hit just below the overflow midpoint', () => {
  const max = Number.MAX_VALUE, half = 2 ** 970
  // The midpoint is max + half. At y=u the root magnitude falls short
  // by u²/(max + sqrt(max²-u²)) < u. At y=0 the tie rounds to infinity.
  for (const sign of [-1, 1]) {
    const args = (x, y) => [origin, [sign * H, 0], [sign * x, y], max, { mode: 'ray', ...tight }]
    check('intersectLineCircle2', args(half, u), points([[sign * max, 0]], [max / H]))
    rejects('intersectLineCircle2', args(half, 0), /distinct finite points/)
    rejects('intersectLineCircle2', args(half * (1 + Number.EPSILON), u), /distinct finite points/)
  }
})

test('line-circle: adjacent offsets split the largest subnormal and smallest normal coordinates', () => {
  const n = 2 ** -1022, d = 2 ** -1048
  // d² = n*u, so n²-d² is u²/4 below (n-u/2)². Reducing d by u
  // adds 2du-u² to the radicand, crossing that midpoint.
  for (const [y, x] of [[d, n - u], [d - u, n]]) {
    check('intersectLineCircle2', [[-H, 0], [H, 0], [0, y], n, tight],
      points([[-x, 0], [x, 0]], [0.5, 0.5]))
  }
})

test('line-circle: the parameter crosses the normal boundary while the rounded point stays fixed', () => {
  const n = 2 ** -1022, radius = 2 * n - u
  // At y=0, t=radius/2 ties to the even n. At y=u the positive
  // x decreases by less than u/2, but t is strictly below the tie.
  for (const [y, t] of [[0, n], [u, n - u]]) {
    check('intersectLineCircle2', [origin, [2, 0], [0, y], radius, tight],
      points([[radius, 0]], [t]))
  }
})
