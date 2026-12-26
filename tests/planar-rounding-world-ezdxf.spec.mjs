import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import {
  exportPlanarContourApproximation,
  verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const oracle = `import io, json, math, struct, sys, ezdxf
from fractions import Fraction as Q
from itertools import combinations

def side(a, b, p):
    return (b[0]-a[0])*(p[1]-a[1]) - (b[1]-a[1])*(p[0]-a[0])

def touches(a, b, c, d):
    for i in (0, 1):
        if max(a[i], b[i]) < min(c[i], d[i]) or max(c[i], d[i]) < min(a[i], b[i]):
            return False
    return side(a,b,c)*side(a,b,d) <= 0 and side(c,d,a)*side(c,d,b) <= 0

def checked(label, expected, data, turn):
    family, shift, _, *rotation = label.split()[0].split('/')
    context = (label, turn)
    doc = ezdxf.read(io.StringIO(data, newline=None))
    audit = doc.audit()
    assert not audit.errors and not audit.fixes, context
    assert doc.dxfversion == 'AC1032' and doc.header['$INSUNITS'] == doc.units == 4, context
    assert len(doc.modelspace()) == len(expected) == (2 if family == 'cross' else 1), context
    rings, edges = [], []
    for entity, target in zip(doc.modelspace(), expected):
        assert entity.dxftype() == 'LWPOLYLINE' and entity.closed, context
        d = entity.dxf
        assert d.elevation == d.thickness == d.const_width == 0 and tuple(d.extrusion) == (0,0,1), context
        rows = entity.get_points('xyseb')
        assert len(rows) == (4 if family == 'cross' else 8), context
        assert all(s == e == b == 0 for x,y,s,e,b in rows), context
        assert [struct.pack('>dd', x, y).hex() for x,y,*_ in rows] == target, context
        ring = [(Q(float(x)), Q(float(y))) for x,y,*_ in rows]
        assert sum(side(ring[0], a, b) for a,b in zip(ring, ring[1:])) > 0, context
        rings.append(ring)
        edges.extend(zip(ring, ring[1:] + ring[:1]))

    # Distinct vertices make shared endpoints unique to adjacent edges.
    assert len({a for a,b in edges}) == len(edges), context
    for (a,b), (c,d) in combinations(edges, 2):
        if b != c and d != a:
            assert not touches(a,b,c,d), context
    if family == 'cross':
        axis = 1 if rotation == ['true'] else 0
        left, right = sorted(sorted(p[axis] for p in ring) for ring in rings)
        assert right[0] - left[-1] == Q(math.ulp(int(shift))), context
    return doc

exchanges = []
for label, expected, data in json.load(sys.stdin):
    doc = checked(label, expected, data, 0)
    for turn in range(1, 4):
        out = io.StringIO()
        doc.write(out)
        data = out.getvalue()
        doc = checked(label, expected, data, turn)
        exchanges.append(data)
print(json.dumps([ezdxf.__version__, exchanges]))`

function xyBits({ point: [x, y] }) {
  const bytes = Buffer.alloc(16)
  bytes.writeDoubleBE(x)
  bytes.writeDoubleBE(y, 8)
  return bytes.toString('hex')
}

test('all 28 world approximations retain their DXF coordinates and topology through three ezdxf rewrites', async t => {
  const drawings = [], samples = []
  for (const { label, request } of roundingCases()) for (const options of [undefined, { budget: 'boundary' }]) {
    const file = await exportPlanarContourApproximation(request, 'DXF', 'millimeter', options)
    if (file.status === 'refused') {
      assert.equal(options, undefined, label)
      assert.equal('data' in file, false, label)
      continue
    }
    assert.equal(file.status, 'verified_checked', label)
    const { geometry, data } = file
    assert.equal(geometry.status, 'verified_checked', label)
    assert.equal(geometry.budget, options?.budget ?? 'cumulative', label)
    const context = `${label} ${geometry.budget}`
    drawings.push([context, geometry.contours.map(r => r.vertices.map(xyBits)), data])
    samples.push({ context, request, options, geometry })
  }
  assert.equal(drawings.length, 28)
  assert.equal(samples.filter(s => s.geometry.budget === 'boundary').length, 18)
  const required = process.env.KJDRAW_BENCH_INTEGRATION_REQUIRED === '1'
  const child = spawnSync(process.env.KJDRAW_PYTHON || 'python', ['-B', '-c', oracle], {
    input: JSON.stringify(drawings), encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024,
    env: {
      ...process.env, PYTHONOPTIMIZE: '0',
      PYTHONPATH: process.env.KJDRAW_EZDXF_PATH || process.env.PYTHONPATH || '',
    },
  })
  if (child.error?.code === 'ENOENT' || /No module named ['"]ezdxf['"]/.test(child.stderr || '')) {
    if (required) assert.fail('Independent ezdxf validator is required but unavailable')
    return t.skip('Independent ezdxf validator unavailable')
  }
  assert.ifError(child.error)
  assert.equal(child.status, 0, child.stderr)
  const [version, exchanges] = JSON.parse(child.stdout)
  if (required) assert.equal(version, '1.4.4')
  else assert.match(version, /^1\.4\.[45]$/)
  assert.equal(exchanges.length, 3 * samples.length)
  for (const [i, data] of exchanges.entries()) {
    const { context, request, options, geometry } = samples[Math.floor(i / 3)]
    const replay = await verifyPlanarContourApproximationFile(request, data, 'DXF', 'millimeter', options)
    assert.deepEqual(replay, geometry, `${context} pass ${i % 3 + 1}`)
  }
})
