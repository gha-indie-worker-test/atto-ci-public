"""Source-free finite state model. Two pin slots, two arena epochs, 3 tickets per epoch.
Atomic transitions, trusted physical return, no memory ordering/refinement claim.
"""
from collections import deque
from dataclasses import dataclass
from itertools import product
@dataclass(frozen=True)
class S:
    epoch:int=0
    issued:int=0
    slots:tuple=(0,0)
    closed:bool=False
    reclaimed:bool=False
    count:int=0

def transitions(s, mutant=''):
    for i in range(2):
        if (not s.closed or mutant=='admit_closed') and not s.reclaimed and not s.slots[i] and s.issued<3:
            a=list(s.slots); a[i]=s.issued+1
            yield ('admit',i), S(s.epoch,s.issued+1,tuple(a),s.closed,s.reclaimed,s.count+1)
    if not s.closed:
        yield ('close',), S(s.epoch,s.issued,s.slots,True,False,0 if mutant=='close_drops_count' else s.count)
    for i,e,t,quiet in product(range(2),range(2),range(1,4),range(2)):
        if s.slots[i] and (e==s.epoch or mutant=='ignore_epoch') and (t==s.slots[i] or mutant=='ignore_ticket') and (quiet or mutant=='ignore_quiet'):
            a=list(s.slots);a[i]=0
            yield ('return',i,e,t,quiet),S(s.epoch,s.issued,tuple(a),s.closed,s.reclaimed,s.count-1)
    if s.closed and not s.reclaimed and (s.count==0 or mutant=='early_reclaim'):
        yield ('reclaim',),S(s.epoch,s.issued,s.slots,True,True,s.count)
    if s.reclaimed and s.epoch<1:
        yield ('restart',),S(s.epoch+1)

def require(ok, message):
    if not ok: raise AssertionError(message)

def check(s,op,n):
    require(n.count==sum(bool(t) for t in n.slots), 'count conservation')
    require(not n.reclaimed or (n.closed and n.count==0), 'reclaim with live pin')
    require(0<=n.issued<=3 and all(0<=t<=n.issued for t in n.slots), 'ticket bounds')
    require(len(set(t for t in n.slots if t))==n.count, 'unique live tickets')
    if op[0]=='admit': require(not s.closed, 'admit after close')
    if op[0]=='return':
        _,i,e,t,q=op
        require((e,t,q)==(s.epoch,s.slots[i],1), 'unauthorized/stale return')
    if s.epoch==n.epoch: require(not s.closed or n.closed, 'reopened within epoch')
    else: require(s.reclaimed and n.epoch==s.epoch+1 and n.count==0, 'unsafe restart')

def explore(mutant=''):
    start=S(); q=deque([(start,[])]); seen={start}; edges=0; ops=set()
    while q:
        s,path=q.popleft()
        for op,n in transitions(s,mutant):
            edges+=1;ops.add(op[0])
            try: check(s,op,n)
            except AssertionError as ex: return False, str(ex),path+[op]
            if n not in seen: seen.add(n);q.append((n,path+[op]))
    return True,len(seen),edges,sorted(ops)
def replay_controls():
    s=S()
    def step(op):
        nonlocal s
        found=[n for label,n in transitions(s) if label==op]
        require(len(found)==1, 'expected enabled: '+str(op))
        check(s,op,found[0]);s=found[0]
    def denied(op):
        require(not any(label==op for label,n in transitions(s)), 'unexpected admission: '+str(op))
    step(('admit',0));step(('return',0,0,1,1));step(('admit',0))
    denied(('return',0,0,1,1)) # old ticket, same epoch/slot
    step(('return',0,0,2,1));step(('close',));step(('reclaim',));step(('restart',));step(('admit',0))
    denied(('return',0,0,1,1)) # old epoch, identical slot/ticket
    denied(('return',0,1,1,0)) # no physical quiescence
    step(('return',0,1,1,1));denied(('return',0,1,1,1)) # duplicate
    step(('close',));step(('reclaim',));denied(('restart',)) # generation exhausted
    print('five replay/denial controls passed')

if __name__=='__main__':
    replay_controls()
    base=explore(); print('baseline:',base); require(base[0] and len(base[3])==5, "baseline failed")
    for m in ('admit_closed','close_drops_count','ignore_epoch','ignore_ticket','ignore_quiet','early_reclaim'):
        result=explore(m);print(m,result);require(not result[0], "mutant survived: "+m)
