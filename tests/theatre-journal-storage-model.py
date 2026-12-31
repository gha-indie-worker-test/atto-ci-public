"""Finite abstraction: one page per allocation, fixed authority and local stamp.
SQLite allocation behavior itself is tested separately, not proven here.
"""
import json
from collections import deque
from dataclasses import dataclass,replace,asdict
@dataclass(frozen=True)
class State:
    authority:int=0
    stamp:int=0
    pages:int=0
    count:int=0
    phase:str='idle'

def explore(cap,limit,mut='correct'):
    init=State(); seen={init}; queue=deque([(init,[])])
    edges=denied=full=0
    def transitions(s):
        nonlocal denied,full
        if s.phase=='idle':
            if s.authority!=s.stamp and mut!='ignore_gap':
                denied+=1;return
            if s.authority<limit:
                yield 'reserve',replace(s,authority=s.authority+1,phase='reserved')
        elif s.phase=='reserved':
            yield 'crash_before_commit',replace(s,phase='idle')
            if s.pages<cap or mut=='ignore_cap':
                yield 'commit',replace(s,pages=s.pages+1,count=s.count+1,stamp=s.authority,phase='idle')
                if mut=='split_stamp':yield 'commit_stamp_without_data',replace(s,stamp=s.authority,phase='idle')
            else:
                full+=1
                yield 'sqlite_full',replace(s,phase='idle',count=s.count+(mut=='partial_full'))
    while queue:
        s,trace=queue.popleft()
        for action,t in transitions(s):
            edges+=1; tr=trace+[action]
            bad=t.pages>cap or t.count!=t.pages or t.stamp!=t.count or t.authority<t.stamp
            if action=='reserve' and s.authority!=s.stamp:bad=True
            if bad:return dict(violation=True,trace=tr,state=asdict(t),mutation=mut)
            if t not in seen:seen.add(t);queue.append((t,tr))
    return dict(violation=False,states=len(seen),edges=edges,denied_gap=denied,full_transitions=full)
if __name__=='__main__':
    good=[explore(cap,cap+2) for cap in range(1,7)]
    controls=[explore(2,4,m) for m in ('ignore_gap','ignore_cap','split_stamp','partial_full')]
    assert all(not x['violation'] for x in good) and all(x['violation'] for x in controls)
    print(json.dumps(dict(configurations=len(good),totals={k:sum(x[k] for x in good) for k in ('states','edges','denied_gap','full_transitions')},controls=controls),indent=2))
