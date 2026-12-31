"""Bounded abstract two-slot reactor ledger; physical-stop evidence is trusted.
No production refinement, weak-memory, or scheduling claim.
"""
from dataclasses import dataclass, replace
from itertools import product
from collections import deque

@dataclass(frozen=True)
class S:
    slots: tuple = ((0,0,0),(0,0,0)) # phase (empty/live/retired), weight, ticket
    issued: int = 0
    items: int = 0
    bytes: int = 0
    closed: bool = False


def actions(limit):
    yield ('close',)
    for i in range(2):
        for w in range(3): yield ('admit',i,w)
        yield ('retire',i)
        for slot,t,quiet in product(range(2),range(limit+1),range(2)):
            yield ('settle',i,slot,t,quiet)


def move(s,i,entry,**kw):
    return replace(s,slots=s.slots[:i]+(entry,)+s.slots[i+1:],**kw)


def step(s,a,ic,bc,limit,fault=''):
    op=a[0]
    if op=='close': return replace(s,closed=True)
    i=a[1]; p,w,t=s.slots[i]
    if op=='admit':
        size=a[2]
        if p==0 and (not s.closed or fault=='closed_admit') and (s.items<ic or fault=='ignore_items') and (size<=bc-s.bytes or fault=='ignore_bytes') and (s.issued<limit or fault=='reuse_ticket'):
            ticket=min(s.issued+1,limit)
            return move(s,i,(1,size,ticket),issued=ticket,items=s.items+1,bytes=s.bytes+size)
    if op=='retire' and p==1:
        return move(s,i,(2,w,t),items=s.items-(fault=='early_refund'),bytes=s.bytes-w*(fault=='early_refund'))
    if op=='settle':
        _,_,slot,receipt,quiet=a
        if (p==2 or (fault=='settle_live' and p==1)) and (slot==i or fault=='ignore_slot') and (receipt==t or fault=='ignore_ticket') and (quiet or fault=='ignore_quiet') and (not s.closed or fault!='block_closed_drain'):
            return move(s,i,(0,0,0),items=s.items-1,bytes=s.bytes-w)
    return s


def need(ok,msg):
    if not ok: raise ValueError(msg)


def check(s,a,t,ic,bc,limit):
    need(t.items==sum(p!=0 for p,w,k in t.slots),'item conservation')
    need(t.bytes==sum(w for p,w,k in t.slots if p),'byte conservation')
    need(0<=t.items<=ic and 0<=t.bytes<=bc,'capacity')
    need(s.issued<=t.issued<=limit,'ticket bound')
    ids=[k for p,w,k in t.slots if p]
    need(len(ids)==len(set(ids)) and all(0<k<=t.issued for k in ids),'live identity')
    need(not s.closed or t.closed,'close monotonicity')
    op=a[0]
    if op=='close':
        need(t==replace(s,closed=True),'close frame');return
    i=a[1];p,w,k=s.slots[i]
    need(t.slots[1-i]==s.slots[1-i],'peer frame')
    if op=='admit':
        size=a[2]; allowed=p==0 and not s.closed and s.items<ic and size<=bc-s.bytes and s.issued<limit
        expected=move(s,i,(1,size,s.issued+1),issued=s.issued+1,items=s.items+1,bytes=s.bytes+size) if allowed else s
    elif op=='retire': expected=move(s,i,(2,w,k)) if p==1 else s
    else:
        _,_,slot,receipt,quiet=a
        allowed=p==2 and slot==i and receipt==k and quiet==1
        expected=move(s,i,(0,0,0),items=s.items-1,bytes=s.bytes-w) if allowed else s
    need(t==expected,op+' exact contract')


def explore(ic,bc,limit,fault=''):
    init=S();seen={init};q=deque([(init,())]);attempts=edges=0;covers=set();acts=tuple(actions(limit))
    while q:
        s,path=q.popleft()
        for a in acts:
            t=step(s,a,ic,bc,limit,fault);attempts+=1
            try: check(s,a,t,ic,bc,limit)
            except ValueError as e: return False,str(e),path+(a,)
            changed=t!=s
            if a[0]=='admit':
                _,i,w=a
                if s.slots[i][0]==0 and not s.closed and s.issued<limit:
                    if s.items==ic and w<=bc-s.bytes and not changed:covers.add('item-denial')
                    if s.items<ic and w>bc-s.bytes and not changed:covers.add('byte-denial')
                if changed and w==0:covers.add('zero-byte-item')
            if a[0]=='settle':
                _,i,slot,receipt,quiet=a;p,w,k=s.slots[i]
                if changed and s.closed:covers.add('closed-drain')
                if p==2 and slot==i and receipt==k and not quiet and not changed:covers.add('not-quiescent')
                if p==2 and slot!=i and receipt==k and quiet and not changed:covers.add('wrong-slot')
                if p==2 and slot==i and 0<receipt<k and quiet and not changed:covers.add('stale-ticket')
                if p==0 and slot==i and 0<receipt<=s.issued and quiet and not changed:covers.add('empty-denial')
            if s.issued==limit and a[0]=='admit' and not s.closed and s.slots[a[1]][0]==0 and s.items<ic and a[2]<=bc-s.bytes and not changed:covers.add('exhaustion')
            if changed:
                edges+=1
                if t not in seen:seen.add(t);q.append((t,path+(a,)))
    return True,len(seen),attempts,edges,sorted(covers)


if __name__=='__main__':
    totals=[0,0,0];witness=set();profiles=0
    for ic,bc,limit in product(range(3),range(4),range(1,4)):
        r=explore(ic,bc,limit);need(r[0],str(r));profiles+=1
        totals=[a+b for a,b in zip(totals,r[1:4])];witness.update(r[4])
    need(len(witness)==9,'missing witness '+str(witness))
    print('BASE',profiles,*totals,sorted(witness))
    for fault in ('closed_admit','ignore_items','ignore_bytes','reuse_ticket','early_refund','settle_live','ignore_slot','ignore_ticket','ignore_quiet','block_closed_drain'):
        r=explore(1,1,2,fault);need(not r[0],fault+' survived');print('MUTANT',fault,r)
