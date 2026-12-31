"""Independent bounded startup/STOP reference, not a production refinement.
A committed launch may physically complete after STOP, but retains debt until
its authenticated outcome and, on success, physical worker exit. No new launch
commit after STOP. Abstract atomic transitions; external receipts trusted.
"""
from dataclasses import dataclass, replace
from collections import deque

U,R,F,L,E,A = range(6)  # unattempted, reserved, in-flight, live, exited, abandoned

@dataclass(frozen=True)
class State:
    phase: tuple
    stopped: bool = False
    returned: bool = False
    committed: int = 0
    exited: int = 0


def debt(s):
    return sum(x in (U,R,F,L) for x in s.phase)


def rank(s):
    return sum(2 if x == F else int(x in (U,R,L)) for x in s.phase) + int(not s.returned)


def move(s,i,p,**kw):
    return replace(s,phase=s.phase[:i]+(p,)+s.phase[i+1:],**kw)


def transitions(s,mutant=''):
    if not s.stopped:
        yield ('stop',-1),replace(s,stopped=True)
    for i,p in enumerate(s.phase):
        if p==U and (not s.stopped or mutant=='reserve_after_stop'):
            yield ('reserve',i),move(s,i,R)
        if p==R and (not s.stopped or mutant=='commit_after_stop'):
            yield ('commit',i),move(s,i,F,committed=s.committed+1)
        if p==F:
            yield ('success',i),move(s,i,L)
            yield ('failure',i),move(s,i,A)
        if p==L and s.stopped:
            yield ('exit',i),move(s,i,E,exited=s.exited+1)
        if s.stopped and (p in (U,R) or (p==F and mutant=='cancel_inflight')):
            yield ('cancel',i),move(s,i,A)
        if s.stopped and p==L and mutant=='duplicate_outcome':
            yield ('success',i),s
        if p==F and mutant=='untrusted_outcome':
            yield ('untrusted_failure',i),move(s,i,A)
    if s.stopped and not s.returned and (not debt(s) or (mutant=='early_return' and L not in s.phase)):
        yield ('return',-1),replace(s,returned=True)


def need(ok,msg):
    if not ok: raise ValueError(msg)


def check(s,op,t):
    name,i=op
    need(not s.stopped or t.stopped,'STOP monotonicity')
    need(not s.returned or t.returned,'return monotonicity')
    need(not t.returned or (t.stopped and debt(t)==0),'return with outstanding debt')
    need(0<=t.exited<=t.committed<=len(t.phase),'counter bounds')
    need(t.exited==t.phase.count(E),'exit accounting')
    need(t.committed==s.committed+int(name=='commit'),'commit accounting')
    if name in ('reserve','commit'):
        need(not s.stopped,'new reservation/commit after STOP')
    if name=='cancel': need(s.phase[i] in (U,R),'cancelled committed launch')
    need(name!='untrusted_failure','unauthenticated completion')
    if name in ('success','failure'): need(s.phase[i]==F,'duplicate or mismatched launch outcome')
    if name=='success': need(debt(t)==debt(s),'success refunded debt')
    if s.stopped: need(rank(t)<rank(s),'STOP progress rank did not decrease')
    if i>=0: need(all(a==b for j,(a,b) in enumerate(zip(s.phase,t.phase)) if j!=i),'foreign slot modified')


def explore(n,mutant=''):
    init=State((U,)*n); seen={init}; todo=deque([(init,())]); edges=0; covers=set(); maxrank=0
    while todo:
        s,path=todo.popleft(); maxrank=max(maxrank,rank(s) if s.stopped else 0)
        succ=list(transitions(s,mutant))
        if s.stopped and not s.returned and not succ: return False,'shutdown deadlock',path
        for op,t in succ:
            edges+=1
            try: check(s,op,t)
            except ValueError as e: return False,str(e),path+(op,)
            if s.stopped and op[0] in ('success','failure'): covers.add('late-'+op[0])
            if s.stopped and op[0]=='cancel': covers.add('cancel-reservation' if s.phase[op[1]]==R else 'cancel-unattempted')
            if op[0]=='exit': covers.add('physical-exit')
            if op[0]=='return': covers.add('clean-return')
            if t not in seen: seen.add(t); todo.append((t,path+(op,)))
    return True,len(seen),edges,maxrank,sorted(covers)

if __name__=='__main__':
    for n in range(1,5):
        r=explore(n); print('BASE',n,r); need(r[0] and len(r[-1])==6,'coverage')
    for m in ('reserve_after_stop','commit_after_stop','cancel_inflight','duplicate_outcome','untrusted_outcome','early_return'):
        r=explore(2,m);print('MUTANT',m,r);need(not r[0],'surviving mutant '+m)
