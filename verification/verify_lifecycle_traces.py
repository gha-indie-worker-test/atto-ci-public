"""Deterministic native/Java trace parity against logical immutable snapshots."""
from collections import Counter
from pathlib import Path
import random, subprocess, tempfile
MAX=(1<<64)-1
rng=random.Random(20261210)
rows=[]; answers=[]; counts=Counter(); events=Counter()

def emit(k,i=0,j=0,v=0,p=0):
    global current, pins, gen, ops, retired, freed
    rows.append(f'{k} {i} {j} {v} {p}')
    s='ok'; x=y=0; before=freed if k else False
    if k==0:
        current=(0,0);pins=[None,None];gen=[v,v];ops=[False,False];retired=freed=False;s='reset'
    elif k==1:
        if ops[i]:s='occupied'
        elif retired:s='rejected'
        else:ops[i]=True
    elif k==2:
        if not ops[i]:s='empty'
        else:ops[i]=False
    elif k==3:
        if not ops[i]:s='empty'
        else:
            s='rejected'
            if not retired:
                for h in range(2):
                    if pins[h] is None and gen[h]<MAX:
                        gen[h]+=1;pins[h]=current;x,y=h,gen[h];s='ok';break
    elif k==4:
        if pins[i] is None:s='empty'
        else:pins[i]=None
    elif k==5:
        if ops[i]:x,y=current
        else:s='empty'
    elif k==6:
        if pins[i] is None:s='empty'
        else:x,y=pins[i]
    elif k==7:
        if not ops[i]:s='empty'
        elif retired:s='retired'
        elif v!=current[0]:s='stale'
        elif v==MAX:s='exhausted'
        elif len({q for q in pins if q is not None and q!=current})==2:s='full'
        else:current=(v+1,p)
    elif k==8:retired=True
    elif k==9:
        if ops[i] and p and v and gen[j]==v and pins[j] is not None:x,y=pins[j]
        else:s='empty'
    freed=retired and not any(ops) and all(q is None for q in pins)
    if freed and not before:events['collection']+=1
    counts[s]+=1;events[(k,s)]+=1;answers.append(f'{s},{x},{y},{int(freed)}')

for seed in (0,(1<<63)-2,MAX-1,MAX):
    for repeat in range(100):
        emit(0,v=seed)
        emit(1);emit(3);emit(7,v=current[0],p=11);emit(3);emit(7,v=current[0],p=22);emit(7,v=current[0],p=33)
        emit(9,j=0,v=gen[0],p=1);emit(9,j=0,v=gen[0],p=0);emit(4);emit(3);emit(9,j=0,v=max(0,gen[0]-1),p=1)
        for n in range(110):
            k=rng.randrange(1,10) if n>=80 else rng.randrange(1,8)
            i=rng.randrange(2);j=rng.randrange(2)
            v=(current[0] if rng.randrange(4) else rng.getrandbits(64)) if k==7 else rng.choice((gen[j],max(0,gen[j]-1),0))
            emit(k,i,j,v,rng.getrandbits(64) if k==7 else rng.randrange(2))
        emit(8);emit(2,0);emit(2,1);emit(4,0);emit(4,1);emit(1);emit(3)
assert events['collection']==400 and counts['full'] and counts['stale'] and counts['retired'] and events[(9,'ok')] and events[(9,'empty')]
here=Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as tmp:
    exe=Path(tmp)/'native';subprocess.run(['g++','-std=c++20','-O2','-Wall','-Wextra','-Werror','-pthread',str(here/'lifecycle_trace.cpp'),'-o',str(exe)],check=True)
    subprocess.run(['javac','-Xlint:all','-Werror','-d',tmp,str(here/'LifecycleTrace.java')],check=True)
    fixture='\n'.join(rows)+'\n'
    for cmd in ([str(exe)],['java','-cp',tmp,'LifecycleTrace']):
        out=subprocess.run(cmd,input=fixture,text=True,capture_output=True,check=True).stdout.splitlines()
        assert len(out)==len(answers),(cmd,len(out),len(answers))
        for n,(a,b) in enumerate(zip(out,answers)):
            assert a==b,(cmd,n,rows[n],a,b)
        print(cmd[0],len(rows),'matches')
print('status',dict(sorted(counts.items())),'collections',events['collection'],'token_ok',events[(9,'ok')],'token_rejected',events[(9,'empty')])
