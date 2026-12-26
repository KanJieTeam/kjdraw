"""Generate synthetic nearest-degree sign reversals at 125 decimal digits."""
from decimal import Decimal as D,getcontext
from fractions import Fraction as F
import math,json,sys

getcontext().prec=125
def atan(x):
    for _ in range(5):
        x/=1+(1+x*x).sqrt()
    s,p=x,x
    for i in range(1,80):
        p*=-x*x
        s+=p/(2*i+1)
    return s*32
pi=16*atan(D(1)/5)-4*atan(D(1)/239)
def arg(y,x):
    if x==0: return pi/2
    return atan(D(y)/D(x))+(pi if x<0 else 0)
def inspect(kind,x,y,r,phase):
    angle=phase*180/pi
    approx=float(phase*D(math.pi)/pi)
    for v in [approx,math.nextafter(approx,math.inf),math.nextafter(approx,-math.inf)]:
        before=D(v)*180/D(math.pi)
        after=D(float(F(v)*180/F(math.pi)))
        if (before-angle)*(after-angle)>=0:continue
        if min(abs(before-angle),abs(after-angle))<D('1e-75'):continue
        yield dict(kind=kind,x=x,y=y,r=r,rad=v,degrees=float(after),target=str(angle),a=str(before-angle),b=str(after-angle))
def generate():
    for m in range(2,20):
      for x in range(-m,m+1):
       for y in range(1,m+1):
        if max(abs(x),y)!=m or math.gcd(x,y)>1:continue
        yield from inspect('line',x,y,None,arg(y,x))
    for den in [1,2,4,8,16]:
      for dx in range(1,4*den):
       for rr in range(1,6*den):
        if den>1 and not (dx%2 or rr%2):continue
        x,r=D(dx)/den,D(rr)/den
        cos=(4+x*x-r*r)/(4*x)
        if abs(cos)>=1:continue
        yield from inspect('circle',float(x),0,float(r),arg((1-cos*cos).sqrt(),cos))
# Retain only the first 64 counterexamples for each type, in search order.
rows=[]
for case in generate():
    if sum(r['kind']==case['kind'] for r in rows)<64:
        rows.append(case)
    if len(rows)==128:
        break
assert len(rows)==128
for k in ['line','circle']:
 assert sum(r['kind']==k for r in rows)==64
with open(sys.argv[1],'x') as file: json.dump(rows,file,indent=2)
