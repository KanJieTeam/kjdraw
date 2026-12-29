"""Major bulges and lines along genuine fences, isolated accounting replay."""
from collections import Counter
from fractions import Fraction as Q
from hashlib import sha256
from pathlib import Path
import json
import runpy
import shutil
import subprocess
import sys

NODE=r"""
import {readFileSync} from 'node:fs'
import {constructSlabNetwork as solve} from './packages/kjdraw-sdk/src/geometry/algebraic-boundary.js'
console.log(process.version)
for(const [seq,policy,slabs] of JSON.parse(readFileSync(0,'utf8'))) {
  try {console.log(JSON.stringify(await solve(seq,policy,slabs)))}
  catch(e) {console.log(JSON.stringify({refusal:e.details??{message:e.message}}))}
}
"""
BASE=runpy.run_path(str(Path(__file__).with_name('algebraic-slab-charge.py')))
R=Q(5,4)


def charges(axis,levels,arcs,lines):
    # The positive bulge 2 lies below y=0 on the circle centered at
    # (0,-3/4) with radius 5/4. Count its monotone projected runs.
    runs=[(0,-2),(-2,0)] if axis else [(-1,-R),(-R,R),(R,1)]
    extrema=[-2] if axis else [-R,R]
    def count(level):
        if axis:
            return 1+(4 if level==0 else 2 if -2<level<0 else int(level==-2))
        # The diameter already supplies one fence event. At |x|=1,
        # one of the circle intersections lies on the diameter.
        t=abs(level)
        return 2+int(t<=R)+int(1<t<R)
    ordered=[-4,*map(Q,levels),4]
    result=[]
    for a,b in zip(ordered,ordered[1:]):
        def inside(p,q):
            return max(a,min(p,q))<min(b,max(p,q))
        charge=arcs*(sum(inside(p,q) for p,q in runs)-sum(a<t<b for t in extrema))
        if axis:
            charge+=3*lines*int(a<=0<=b)
        else:
            charge+=lines*sum(inside(p,q) for p,q in [(-2,-1),(-1,1),(1,2)])
        charge+=(count(a) if a!=-4 else 0)+(count(b) if b!=4 else 0)
        result.append(charge)
    return result


def trials():
    t=2.**-1074
    for axis,levels in [
        (0,[-1.25,-1.125,-1,-t,0,t,1,1.125,1.25]),
        (0,[-1.5,-1,-0.5,0.5,1,1.5]),
        (0,[-1.125,1.125]),
        (1,[-2,-1,0]),(1,[-1.5,-t,0,t]),(1,[-2.5,-1.5,-0.25,0.5]),
        (1,[0]),(1,[-2])]:
        for m,n in [(1,1),(2,3),(7,5)]:
            for sign in [1,-1]:
                seq=[]
                for amount,r,b in [(m,1,2),(n,2,0)]:
                    for i in range(amount):
                        s=sign*(-1)**i
                        seq.append(dict(start=[-s*r,0,0],end=[s*r,0,0],bulge=s*b))
                cost=charges(axis,levels,m,n)
                for delta in (-1,0,1):
                    yield seq,dict(maxSubdivisions=max(cost)+delta),dict(axis=axis,cuts=levels),delta,cost


def verify(g,seq):
    assert seq==g['sources'] and g['exponent']==0
    assert len(g['edges'])==4 and len(g['faces'])==len(g['walks'])==2
    assert g['faces'][0]['shell'] is None and len(g['faces'][0]['holes'])==1
    points=[]
    for p in g['points']:
        assert int(p['y'])==0 and (int(p['r'])==0 or int(p['u'])==int(p['v'])==0)
        points.append(Q(int(p['x']),int(p['w'])))
    assert sorted(points)==[-2,-1,1,2]
    arcs=[(i,c['bulge']<0,None) for i,c in enumerate(seq) if c['bulge']]
    lines=[(i,c['start'][0]>0,None) for i,c in enumerate(seq) if not c['bulge']]
    expected={(-2,-1,False):lines,(-1,1,False):lines,(1,2,False):lines,(-1,1,True):arcs}
    darts={}
    for i,e in enumerate(g['edges']):
        a,b=points[e['from']],points[e['to']]
        reverse=a>b
        uses=[(u['source'],u['reverse']!=reverse,u.get('half')) for u in e['uses']]
        key=(min(a,b),max(a,b),bool(seq[uses[0][0]]['bulge']))
        assert expected.pop(key)==uses
        darts[key]=2*i+int(reverse)
    assert not expected
    inside=g['walks'][g['faces'][1]['shell']]
    assert sorted(inside)==sorted([darts[-1,1,True],darts[-1,1,False]^1])


def inventory():
    result=BASE['inventory']()
    result[Path(__file__).name]=sha256(Path(__file__).read_bytes().replace(b'\r\n',b'\n')).hexdigest()
    return result


def main():
    if not __debug__ or len(sys.argv)!=2:
        raise SystemExit('Run with assertions and a fresh report path')
    before=inventory()
    cases=list(trials())
    data=json.dumps([row[:3] for row in cases]).encode()
    raw=subprocess.check_output([shutil.which('node'),'--input-type=module','-e',NODE],input=data)
    version,*results=raw.splitlines()
    assert len(results)==len(cases) and before==inventory()
    counts=Counter()
    for row,raw in zip(cases,results):
        seq,policy,slabs,delta,cost=row
        g=json.loads(raw)
        try:
            if delta<0:
                assert g['refusal']['reason']=='subdivision budget'
                assert g['refusal']['code']=='unsupported_geometry'
                counts['budgetRefusals']+=1
            else:
                verify(g,seq)
                counts['atLimit' if not delta else 'aboveLimit']+=1
        except Exception:
            print(policy,slabs,delta,cost,g.get('refusal'))
            raise
    report=dict(schema='kjdraw.overlay-major-charge.v1',summary=counts,node=version.decode(),sha256LF=before,
                input=sha256(data).hexdigest(),output=sha256(b'\n'.join(results)).hexdigest(),
                scope=['Internal constructSlabNetwork directly, independent major-arc projection count.',
                       'Both axes, subnormal cuts, both traversal directions, along-fence diameter and replicas.'])
    with Path(sys.argv[1]).open('x',encoding='utf8',newline='\n') as out:
        json.dump(report,out,indent=2)
        out.write('\n')
    print(dict(counts))


if __name__=='__main__':
    main()
