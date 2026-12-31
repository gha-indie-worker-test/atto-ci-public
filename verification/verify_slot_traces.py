"""Differential host reference test using logical immutable snapshots, not physical slots."""
from collections import Counter
from pathlib import Path
import random, subprocess, tempfile
MAX=(1<<64)-1
rng=random.Random(81273)
ops=[]; outputs=[]; census=Counter()

def emit(op,h,v,p,valid):
    global current, pins
    ops.append(f'{op} {h} {v} {p} {int(valid)}')
    status='ok'
    if op==5: current=(v,p);pins=[None,None];status='reset'
    elif op==1:
        if pins[h] is not None:status='occupied'
        else:pins[h]=current
    elif op==2:
        if pins[h] is None:status='empty'
        else:pins[h]=None
    elif op==3 and pins[h] is None:status='empty'
    elif op==4:
        if not valid:status='invalid'
        elif v!=current[0]:status='stale'
        elif v==MAX:status='exhausted'
        elif len({s[0] for s in pins if s is not None and s!=current})==2:status='full'
        else:current=(v+1,p)
    s=pins[h] if op==3 and pins[h] is not None else current
    outputs.append(f'{status},{s[0]},{s[1]}');census[status]+=1

for start in (0,(1<<63)-2,MAX-3,MAX):
    emit(5,0,start,17,True)
    for op,h in ((1,0),(4,0),(1,1),(4,0),(4,0),(3,0),(3,1),(2,0),(4,0),(2,0)):
        emit(op,h,current[0],rng.getrandbits(64),True)
    for i in range(12500):
        if i%125==0:emit(5,0,start,rng.getrandbits(64),True)
        op=rng.randrange(5);h=rng.randrange(2);v=current[0] if rng.randrange(4) else rng.getrandbits(64)
        emit(op,h,v,rng.getrandbits(64),rng.randrange(8)!=0)
assert set(census)=={'ok','reset','occupied','empty','stale','full','invalid','exhausted'},census
here=Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as tmp:
    exe=Path(tmp)/'slot-trace'
    subprocess.run(['g++','-std=c++20','-O2','-Wall','-Wextra','-Werror','-pthread',str(here/'slot_pool_trace.cpp'),'-o',str(exe)],check=True)
    subprocess.run(['javac','-Xlint:all','-Werror','-d',tmp,str(here/'SlotPool.java')],check=True)
    fixture='\n'.join(ops)+'\n'; expected='\n'.join(outputs)+'\n'
    for cmd in ([str(exe)],['java','-cp',tmp,'SlotPool']):
        result=subprocess.run(cmd,input=fixture,text=True,capture_output=True,check=True).stdout
        assert result==expected,cmd
        print(cmd[0],len(ops),'matches')
print(dict(sorted(census.items())))
