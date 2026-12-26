import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrame } from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const oracle = `import io, json, math, sys, ezdxf
from fractions import Fraction as Q

# Analytic intersections in the fixture's axes, independent of the SDK frame.
def expected(label):
    if label in ('clustered-tips','dense-tips'):
        t, r = Q(1,2**1074), 4-Q(1,2**51)
        k = 3 if label == 'clustered-tips' else 27
        caps = [[(2*i*t,Q(7,4)),((2*i+1)*t,2),((2*i-1)*t,2)] for i in range(1,k)]
        return [[(0,0),(4,0),(4,2),(r,2),(3,Q(1,2)),(t,Q(1,2)),(t,2),(0,2)],
                *caps, [(1,Q(7,4)),(2,2),((2*k-1)*t,2)], [(3,Q(7,4)),(r,2),(2,2)]]
    if label == 'oblique-midpoints':
        t, r, x, y = Q(1,2**1074), 4-Q(1,2**51), Q(1,2**22), 2-Q(1,2**52)
        u, v = (500000002,-499999999), (500000000,-499999999)
        return [[(t,2),(x/2,y),(x,2)], [(x,2),(2+x/2,y),(r,2)],
                [(10**9,-10**9),u,v], [(4,2),(r,2),u], [(0,2),v,(t,2)]]
    if label in ('two-axes','two-ticks','narrow-width','narrow-height','narrow-square'):
        t = Q(1,2**1074)
        x = 4 if label in ('two-axes','narrow-height') else 2*t
        y = 4 if label in ('two-axes','narrow-width') else 2*t
        return [[(t,t), (x,t), (x,y), (t,y)]]
    if label == 'paired-supports':
        t = Q(1,2**1074)
        a,b,c = (-10**9,-10**9), (4,4), (-10**9,4)
        p,q,r = (t,t), (4-Q(1,2**16),4), (-10**9,4-Q(1,2**44))
        return [[a,p,r], [p,b,q], [q,c,r]]
    if label == 'four-contacts':
        p, q = (Q(1,2**1074),2), (4-Q(1,2**51),2)
        y = 2-Q(1,2**51)
        return [[(0,0),(Q(1e-7),Q(1,2**52)),(2,-10**9),(10**9,-10**9),
                 (4,0),(2,Q(1,2)),p,(0,2)], [(4,0),(4,2),q],
                [p,(1,y),(2,2)], [(2,2),(3,y),q]]
    if label == 'subnormal-anchor':
        a = Q(1,2**1023)
        return [[(0,a), (1+Q(1,2**52),a), (Q(1,2),a+Q(3,2**1074))]]
    if label == 'scaled-anchor':
        a = Q(1,2**51)
        return [[(0,a), (1+Q(1,2**52),a), (Q(1,2),a+Q(3,2**103))]]
    if label == 'shifted-shared-edge':
        t = Q(1,2**1074)
        return [[(0,t), (1+Q(1,2**52),t), (Q(1,2),4*t)]]
    if label == 'slanted-cut':
        return [[(0,0), (Q(5,2),0), (Q(5,2),2), (2,2)],
                [(3,0), (4+Q(1,2**50),0), (Q(7,2),Q(3,2**1074))]]
    if label in ('slanted-motion','last-height','height-and-scale','adjacent','shared-edge','band'):
        return [[(0,0), (1+Q(1,2**52),0), (Q(1,2),Q(3,2**1074))]]
    if label.startswith('thin-output-'):
        n = int(label.split('-')[-1])
        return [[(0,0), (1+Q(1,2**52),0), (Q(1,2),Q(3,2**n))]]
    if label in ('triple-contact','long-axis','long-axis-subnormal','two-long-axes'):
        p, q = (Q(1,2**1074),2), (4-Q(1,2**51),2)
        y = 2-Q(1,2**51)
        near = Q(1,2**1074) if label == 'long-axis-subnormal' else Q(1,2**52)
        far = [(2,-10**9)] if label.startswith('long-axis') else []
        if label == 'two-long-axes':
            far = [(2,-10**9),(10**9,-10**9)]
        return [[(0,0), (Q(1e-7),near), *far, (4,0), (4,2), q, (2,Q(1,2)), p, (0,2)],
                [p, (1,y), (2,2)], [(2,2), (3,y), q]]
    if label == 'double-contact':
        p, q = (Q(1,2**1074),2), (4-Q(1,2**51),2)
        return [[(0,0), (Q(1e-7),Q(1,2**52)), (4,0), (4,2), q, (2,Q(1,2)), p, (0,2)],
                [q, p, (2,Q(3,2))]]
    if label.startswith('edge-'):
        p = {'edge-flat':(1e-7,2**-52), 'edge-oblique':(6e-8,8e-8),
             'edge-round':(1.25e-8,9.921567416492215e-8), 'edge-tiny':(1e-7,2**-1074)}[label]
        x, y = map(Q,p)
        assert x*x+y*y > Q(1e-7)**2
        return [[(0,0), (x,y), (4,0), (4,2), (2,2), (0,2)],
                [(2,2), (3,3), (1,3)]]
    if label.startswith('touch'):
        x = Q(1,2**1074) if 'tiny' in label else 2
        right, left, y = (1,-1,3) if label == 'touch-tiny' else (3,1,1 if 'hole' in label else 3)
        return [[(0,0), (4,0), (4,2), (x,2), (0,2)],
                [(x,2), (right,y), (left,y)]]
    if label == 'diagonal':
        y = Q(1, 2**53)
        return [[(-1,y), (y,y), (1,1), (-1,1)]]
    if label == 'sixteenth':
        return [[(1+Q(1,2**56),0), (1+Q(1,16),0), (2,15), (1+Q(1,2**52),15)]]
    if label in ('subdivision', 'corner'):
        near = 1+Q(1,2**52)
        notch = [(Q(17,16),-Q(1,8)), (Q(35,32),0)] if label == 'corner' else []
        return [[(1+Q(1,2**56),0), (near,0), *notch, (Q(9,8),0), (Q(9,8),15), (near,15)],
                [(Q(5,4),0), (Q(11,8),0), (Q(11,8),15), (Q(5,4),15)]]
    family, shift, k, *rotation = label.split('/')
    origin = int(shift)
    h = Q(math.ulp(origin)) * int(k) / (8 if family == 'cross' else 16)
    if family == 'cross':  # notch sides x = +/-(y+h)
        rings = [[(-5,0), (-h,0), (-3-h,3), (-5,3)],
                 [(h,0), (5,0), (5,3), (3+h,3)]]
    else:  # clipping line x = y/4+h
        rings = [[(-5,-6), (h-Q(3,2),-6), (h,0), (0,-h),
                  (-2,-4), (2*h,4*h), (1+h,4), (-5,4)]]
    return [[(-y,origin+x) if rotation == ['true'] else (origin+x,y)
             for x,y in ring] for ring in rings]

def cycles(rings):
    return sorted(min(r[i:] + r[:i] for i in range(len(r))) for r in rings)

def checked(label, data):
    doc = ezdxf.read(io.StringIO(data, newline=None))
    audit = doc.audit()
    assert not audit.errors and not audit.fixes, label
    assert doc.header['$INSUNITS'] == doc.units == 4, label
    assert len(doc.modelspace()) == 1, label
    insert = doc.modelspace()[0]
    assert insert.dxftype() == 'INSERT', label
    d = insert.dxf
    assert d.row_count == d.column_count == 1 and d.rotation == 0, label
    assert d.xscale == d.yscale == d.zscale == 1 and tuple(d.extrusion) == (0,0,1), label
    block = doc.blocks[d.name]
    assert tuple(block.block.dxf.base_point) == (0,0,0) and block.units in (0,4), label
    ox, oy, oz = map(Q, d.insert)
    assert oz == 0, label
    rings = []
    for entity in block:
        assert entity.dxftype() == 'LWPOLYLINE' and entity.closed, label
        assert entity.dxf.elevation == 0 and tuple(entity.dxf.extrusion) == (0,0,1), label
        points = entity.get_points('xyb')
        assert all(b == 0 for x,y,b in points), label
        # Convert each binary64 separately before adding the translation.
        rings.append([(ox + Q(float(x)), oy + Q(float(y))) for x,y,b in points])
    assert cycles(rings) == cycles(expected(label)), label
    return doc

exchanges = []
for label, data in json.load(sys.stdin):
    doc = checked(label, data)
    for turn in range(3):
        out = io.StringIO()
        doc.write(out)
        data = out.getvalue()
        doc = checked(label, data)
        exchanges.append([label, data])
print(json.dumps([ezdxf.__version__, exchanges]))`

test('ezdxf preserves all 18 world boundaries, native retries, shared contacts and borderline edges', async t => {
  const drawings = []
  const cases = roundingCases()
  assert.equal(cases.length,18)
  const y = 2**-53, left = -2+2**-51
  const add = (label,rows,operation='intersection') => cases.push({label,request:{
    operation,tolerance:1e-7,contours:rows.map(row => ({
      closed:true,vertices:row.map(([x,y]) => ({point:[x,y,0]})),
    })),
  }})
  const outer = [[0,0],[4,0],[4,2],[0,2]]
  const tiny = 3*Number.MIN_VALUE, w = 1+2**-52
  const step = Number.MIN_VALUE
  for (const [label,count] of [['clustered-tips',5],['dense-tips',53]]) add(label,[outer,[
    ...Array.from({length:count},(_,i) => [(i+1)*step,i%2 ? 1.75 : 2]),
    [1,1.75],[2,2],[3,1.75],[4-2**-51,2],[3,.5],[step,.5],
  ]],'difference')
  add('oblique-midpoints',[
    [[1e9,-1e9],[4,2],[0,2]],
    [[step,2],[2**-23,2-2**-52],[2**-22,2],[2+2**-23,2-2**-52],[4-2**-51,2],
     [500000002,-499999999],[500000000,-499999999]],
  ],'difference')
  for (const [label,x,y] of [
    ['narrow-width',2*step,4],['narrow-height',4,2*step],['narrow-square',2*step,2*step],
  ]) add(label,[
    [[-16,-16],[x,-16],[x,y],[-16,y]],
    [[step,step],[8,step],[8,8],[step,8]],
  ])
  for (const [label,s] of [['two-axes',4],['two-ticks',2*step]]) add(label,[
    [[-1e9,-1e9],[s,-1e9],[s,s],[-1e9,s]],
    [[step,step],[5e8,step],[5e8,5e8],[step,5e8]],
  ])
  add('paired-supports',[
    [[-1e9,-1e9],[4,4],[-1e9,4]],
    [[step,step],[4-2**-16,4],[-1e9,4-2**-44]],
  ],'difference')
  add('two-long-axes',[
    [[0,0],[1e-7,2**-52],[2,-1e9],[1e9,-1e9],[4,0],[4,2],[2,2],[0,2]],
    [[step,2],[1,2-2**-51],[2,2],[3,2-2**-51],[4-2**-51,2],[2,.5]],
  ],'difference')
  add('four-contacts',[
    [[0,0],[1e-7,2**-52],[2,-1e9],[1e9,-1e9],[4,0],[4,2],[2,2],[0,2]],
    [[step,2],[1,2-2**-51],[2,2],[3,2-2**-51],[4-2**-51,2],[4,0],[2,.5]],
  ],'difference')
  const anchor = 2**-51, delta = 2**-103
  const base = 2**-1023
  add('subnormal-anchor',[
    [[-2,base],[w,base],[1-w,base+8*step],[-.5,2]],
    [[0,base],[.5,base+3*step],[w,base],[1,-2],[.5,-2]],
  ])
  add('scaled-anchor',[
    [[-2,anchor],[w,anchor],[1-w,anchor+8*delta],[-.5,anchor+2]],
    [[0,anchor],[.5,anchor+3*delta],[w,anchor],[1,anchor-2],[.5,anchor-2]],
  ])
  add('band',[
    [[-2,0],[w,0],[1-w,2e-32],[-.25,4e-32],[-.5,2]],
    [[0,0],[.5,tiny],[w,0],[1,-2],[.5,-2]],
  ])
  add('shifted-shared-edge',[
    [[-2,step],[w,step],[1-w,7*step],[-.5,2]],
    [[0,step],[.5,4*step],[w,step],[1,-2],[.5,-2]],
  ])
  add('slanted-cut',[
    [[0,0],[5,0],[5,2],[2,2]],
    [[-1,-2],[-1,2],[2.5,2],[2.5,0],[3,0],[3.5,tiny],[4+2**-50,0],[4,-2]],
  ])
  add('slanted-motion',[
    [[-2,0],[2,0],[1.5,2],[-1.75,2]],
    [[0,0],[.5,tiny],[w,0],[1,-2],[0,-2]],
  ])
  for (const [label,u] of [
    ['last-height',2e-14],['height-and-scale',1e-20],['adjacent',1e-32],['shared-edge',tiny],
  ]) add(label,[
    [[-2,0],[w,0],[1-w,2*u],[-.5,2]],
    [[0,0],[.5,tiny],[w,0],[1,-2],[.5,-2]],
  ])
  for (const n of [90,1074]) add('thin-output-'+n,[
    [[-2,0],[2,0],[2,2],[-2,2]],
    [[0,0],[.5,3*2**-n],[1+2**-52,0],[1,-2],[0,-2]],
  ])
  add('triple-contact',[
    [outer[0],[1e-7,2**-52],...outer.slice(1)],
    [[Number.MIN_VALUE,2],[1,2-2**-51],[2,2],[3,2-2**-51],[4-2**-51,2],[2,.5]],
  ],'difference')
  for (const [label,near] of [['long-axis',2**-52],['long-axis-subnormal',step]]) add(label,[
    [[0,0],[1e-7,near],[2,-1e9],[4,0],[4,2],[2,2],[0,2]],
    [[step,2],[1,2-2**-51],[2,2],[3,2-2**-51],[4-2**-51,2],[2,.5]],
  ],'difference')
  add('double-contact',[
    [outer[0],[1e-7,2**-52],...outer.slice(1)],
    [[Number.MIN_VALUE,2],[2,1.5],[4-2**-51,2],[2,.5]],
  ],'difference')
  add('touch',[outer,[[2,2],[3,3],[1,3]]],'union')
  add('touch-hole',[outer,[[2,2],[3,1],[1,1]]],'difference')
  add('touch-tiny',[outer,[[Number.MIN_VALUE,2],[1,3],[-1,3]]],'union')
  add('touch-tiny-hole',[outer,[[Number.MIN_VALUE,2],[3,1],[1,1]]],'difference')
  for (const [label,p] of [
    ['edge-flat',[1e-7,2**-52]],['edge-oblique',[6e-8,8e-8]],
    ['edge-round',[1.25e-8,9.921567416492215e-8]],['edge-tiny',[1e-7,Number.MIN_VALUE]],
  ]) add(label,[[outer[0],p,...outer.slice(1)],[[2,2],[3,3],[1,3]]],'union')
  add('diagonal',[
    [[-1,-1],[1,1],[-1,1]],
    [[left,y],[6,y],[6,.125],[6,.25],[6,.375],[6,2],[-.125,2],[-.25,2],[-.5,2],[-.75,2],[left,2]],
  ])
  add('sixteenth',[
    [[1,-1],[1+2**-52,15],[2,15]],
    [[0,0],[2.5,0],[2.5,16],[0,16]],
  ])
  for (const label of ['subdivision','corner']) {
    const notch = label === 'corner' ? [[1.0625,-.125],[1.09375,0]] : []
    add(label,[
      [[1,-1],[1+2**-52,15],[1.125,15],[1.125,-.5],[1.25,-.5],[1.25,15],[1.375,15],[1.375,-1]],
      [[0,0],[1+2**-52,0],...notch,[2.5,0],[2.5,16],[0,16]],
    ])
  }
  for (const { label, request } of cases) {
    const result = await exportPlanarContourFrame(request, 'DXF', 'millimeter')
    assert.equal(result.status, 'verified_checked', `${label} ${result.reason}`)
    drawings.push([label, result.data])
  }
  assert.equal(drawings.length, 57)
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
  assert.equal(exchanges.length, 3 * cases.length)
  for (const [i, [label, data]] of exchanges.entries()) {
    const sample = cases[Math.floor(i / 3)]
    assert.equal(label, sample.label)
    const actual = await readPlanarContourFrame(data, 'DXF', 'millimeter')
    const checked = await verifyPlanarContourFrame(sample.request, actual)
    assert.equal(checked.status, 'verified_checked', label)
  }
})
