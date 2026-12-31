"""Bounded SC reference: two reclaimers, two epochs, two pin tickets per epoch.
Each reclaimer load, claim CAS and physical completion is a separate step.
Assumes trusted physical completion and atomic CAS on generation/phase/count.
Not a production runtime, weak-memory or liveness proof.
"""
from collections import deque
from dataclasses import dataclass, replace
from itertools import product

@dataclass(frozen=True)
class S:
    epoch: int = 0
    phase: int = 0  # open, closed, claimed, completed
    issued: int = 0
    pin: int = 0
    owner: int = -1
    frees: tuple = (0, 0)
    loads: tuple = (None, None)


def setload(s, i, v):
    a = list(s.loads)
    a[i] = v
    return replace(s, loads=tuple(a))


def edges(s, fault=''):
    if s.phase == 0 and s.pin == 0 and s.issued < 2:
        yield ('pin',), replace(s, issued=s.issued+1, pin=s.issued+1)
    if s.pin:
        for e,t in product(range(2), range(1,3)):
            if (e == s.epoch or fault == 'stale_return') and t == s.pin:
                yield ('return',e,t), replace(s,pin=0)
    if s.phase == 0:
        yield ('close',), replace(s,phase=1)
    for i in range(2):
        if s.loads[i] is None:
            yield ('load',i), setload(s,i,(s.epoch,s.phase,s.pin))
        else:
            e,p,c = s.loads[i]
            n = setload(s,i,None)
            if (e == s.epoch or fault == 'stale_claim') and p == 1 and (c == 0 or fault == 'early_claim') and s.phase == 1 and (s.pin == 0 or fault == 'early_claim'):
                yield ('claim',i,e), replace(n,phase=2,owner=i)
            elif fault == 'double_claim' and p == 1 and c == 0 and s.phase == 2 and e == s.epoch:
                yield ('claim',i,e), replace(n,owner=i)
            else:
                yield ('retry',i), n
        for e in range(2):
            if s.phase == 2 and (i == s.owner or fault == 'wrong_owner') and (e == s.epoch or fault == 'stale_finish'):
                f=list(s.frees);f[s.epoch]+=1
                yield ('finish',i,e), replace(s,phase=3,owner=-1,frees=tuple(f))
    if s.epoch == 0 and (s.phase == 3 or (fault == 'early_restart' and s.phase == 2)):
        yield ('restart',), S(epoch=1,frees=s.frees,loads=s.loads)


def require(ok,msg):
    if not ok: raise ValueError(msg)


def check(s,op,t):
    require(t.phase < 2 or t.pin == 0,'claim with live pin')
    require((t.owner in (0,1)) == (t.phase == 2),'claim owner invariant')
    require(all(x in (0,1) for x in t.frees),'double free')
    require(t.frees[t.epoch] == int(t.phase == 3),'physical completion accounting')
    if t.epoch: require(t.frees[0] == 1,'restart before physical completion')
    if op[0] == 'claim': require(s.phase == 1 and not s.pin and op[2] == s.epoch,'invalid claim')
    if op[0] == 'finish': require(s.phase == 2 and op[1] == s.owner and op[2] == s.epoch,'invalid completion')
    if op[0] == 'return': require(op[1:] == (s.epoch,s.pin),'stale return')
    if op[0] == 'restart': require(s.phase == 3,'premature restart')
    if s.epoch == t.epoch: require(t.phase >= s.phase,'phase rollback')


def explore(fault=''):
    initial=S(); seen={initial}; q=deque([(initial,())]); count=0; covered=set()
    while q:
        s,path=q.popleft()
        for op,t in edges(s,fault):
            count+=1; covered.add(op[0])
            try: check(s,op,t)
            except ValueError as e: return False,len(seen),count,str(e),path+(op,)
            if t not in seen: seen.add(t);q.append((t,path+(op,)))
    return True,len(seen),count,sorted(covered)

if __name__ == '__main__':
    r=explore();print('BASE',r);require(r[0] and len(r[3])==8,'coverage')
    for fault in ('stale_return','stale_claim','early_claim','double_claim','wrong_owner','stale_finish','early_restart'):
        r=explore(fault);print(fault,r);require(not r[0],'surviving mutant: '+fault)
