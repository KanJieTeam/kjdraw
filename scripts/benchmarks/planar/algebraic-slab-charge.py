"""Independent vertical slab charges and exact final rotations on circle families."""
from collections import Counter
from fractions import Fraction as Q
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
import runpy
import shutil
import subprocess
import sys

BASE=Path('scripts/benchmarks/planar/algebraic-diameter-proof.py')
oracle=runpy.run_path(str(BASE))
SDK=Path('packages/kjdraw-sdk/src/geometry')


def inventory():
    hashes=oracle['inventory']()
    files=[Path(__file__)]
    for stem in ('network-embedding','network-atoms','network-contact','network-join','arc-certificate','planar-certificate'):
        files.extend(SDK/(stem+s) for s in ('.js','.ts'))
    files.extend(sorted(SDK.glob('network-slab-budget.*')))
    for f in files:
        hashes[f.name]=sha256(f.read_bytes().replace(b'\r\n',b'\n')).hexdigest()
    return hashes


def costs(seq,cuts):
    # Integer and rational abscissas suffice. Each open input half and
    # the diameter are strictly monotone in x on this particular family.
    graph,_,_=oracle['expected'](seq)
    c=list(map(Q,cuts))
    fences=[]
    for level in c:
        events={Q(0)}  # The line crosses every cut.
        for x,r in {(Q(s['center'][0]),Q(s['radius'])) for s in seq if 'center' in s}:
            v=r*r-(level-x)**2
            if v>=0:
                events.update([v,-v])
        fences.append(1+len(events))
    xmin=min(min(a[0],b[0]) for a,b,_ in graph)
    xmax=max(max(a[0],b[0]) for a,b,_ in graph)
    assert xmin<c[0] and c[-1]<xmax
    loads=[]
    for i,(left,right) in enumerate(zip([xmin]+c,c+[xmax])):
        charge=(fences[i-1] if i else 0)+(fences[i] if i<len(c) else 0)
        for a,b,uses in graph:
            p,q=sorted([a[0],b[0]])
            assert p<q
            if p<right and q>left:
                charge+=len(uses)
        loads.append(charge)
    return loads


def rows():
    base=[(-2,5),(-1,6),(0,7),(1,6),(2,5),(0,3)]
    families=[g for n in (4,5,6) for g in combinations(base,n)]
    families.extend([((-5,13),(0,12),(5,13)),tuple((x,10) for x in range(-5,6)),
                     tuple((x,x+1) for x in range(8))+tuple((-x-2,x+1) for x in range(8))])
    for i,family in enumerate(families):
        for variant in (0,1):
            seq,_,y=oracle['drawing'](family,variant)
            seq=[s for s in seq if 'startAngle' not in s]
            shift,scale=(32768.5,0.5) if variant else (0,1)
            for k,levels in enumerate([[-2,-1,0,1,2],[-3,-1.5,-0.5,0.5,1.5,3]]):
                cuts=[shift+t*scale for t in levels]
                load=costs(seq,cuts)
                peak=max(load)
                for delta in [0,-1,1]:
                    yield (i,variant,k,delta),seq,dict(axis='x',cuts=cuts,maxSubdivisions=peak+delta),y,load


def main():
    baseline=sys.argv[2:]==['--baseline']
    if not __debug__ or not (baseline or len(sys.argv)==2):
        raise SystemExit('Run with assertions and a fresh output path')
    tests=list(rows())
    before=inventory()
    data=json.dumps([(seq,opts) for _,seq,opts,_,_ in tests],allow_nan=False).encode()
    raw=subprocess.check_output([shutil.which('node'),'--input-type=module','-e',oracle['NODE']],input=data)
    version,*results=raw.splitlines()
    assert len(results)==len(tests) and inventory()==before
    counts=Counter()
    probes=[]
    errors=[]
    for (name,seq,opts,y0,load),result in zip(tests,results):
        g=json.loads(result)
        try:
            if name[-1]<0 or baseline:
                assert g['refusal']['code']=='unsupported_geometry'
                assert g['refusal']['reason']=='subdivision budget'
                counts['belowLimitRefusals' if name[-1]<0 else 'oldBudgetRefusals']+=1
            else:
                oracle['check'](seq,g,y0,counts)
                counts['atLimit' if name[-1]==0 else 'aboveLimit']+=1
            if name[-1]==0:
                probes.append(dict(id=name[:3],charge=load))
        except Exception as e:
            errors.append([name,load,g.get('refusal'),str(e)[:200]])
    if errors:
        print('Mismatch count',len(errors),dict(counts))
        print('By delta',Counter(e[0][-1] for e in errors))
        print('By reason',Counter(str(e[2])[:120] for e in errors))
        print(*errors[:6],sep='\n')
        raise SystemExit(1)
    report=dict(schema='kjdraw.overlay-exact-charge.v1',baseline=baseline,summary=counts,node=version.decode(),sha256LF=before,
                input=sha256(data).hexdigest(),output=sha256(b'\n'.join(results)).hexdigest(),probes=probes,
                scope=['Independent vertical charges from exact final edge x-ranges and signed squared fence heights.',
                       'Common diameter, circles, reversed copies, bulge semicircles, triple points and tangencies.',
                       'Public API tests do not pin the internal branch or prove arbitrary curves.'])
    with Path(sys.argv[1]).open('x',encoding='utf8',newline='\n') as out:
        json.dump(report,out,indent=2)
        out.write('\n')
    print(dict(counts))


if __name__=='__main__':
    main()
