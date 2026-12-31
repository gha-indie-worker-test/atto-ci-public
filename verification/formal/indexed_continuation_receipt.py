"""Independent bounded reachability, not production runtime or weak-memory proof."""
from collections import deque, Counter
from itertools import product

def need(ok, message):
    if not ok: raise RuntimeError(message)

def candidate(s, a, cap, lim, mutant=''):
    slots, closed, busy = s
    op, i, caller, ti, tg, to = a
    if op == 'close':
        return (slots, True, busy)
    if not 0 <= i < len(slots): return s
    p, g, owner = slots[i]
    new = None; delta = 0
    if op == 'alloc' and p == 0 and not closed and (busy < cap or mutant=='capacity') and g < lim and caller > 0:
        new=(1,g+1,caller); delta=1
    elif op in ('retire','settle') and p == (1 if op=='retire' else 2):
        if (ti==i or mutant=='slot') and (tg==g or mutant=='generation') and (to==owner and caller==owner or mutant=='owner'):
            if op=='retire':
                new=(2,g,owner) if mutant!='early_refund' else (0,g,0)
                delta=0 if mutant!='early_refund' else -1
            else:
                new=(3 if g==lim else 0,g,0);delta=-1
    if new is None:return s
    return (slots[:i]+(new,)+slots[i+1:],closed,busy+delta)

def oracle(s, a, cap, lim):
    slots,closed,_=s
    op,i,caller,ti,tg,to=a
    if op=='close':return (slots,True,sum(x[0] in (1,2) for x in slots))
    if i not in range(len(slots)):return s
    p,g,o=slots[i]
    r=list(slots)
    if op=='alloc':
        if closed or sum(x[0] in (1,2) for x in slots)>=cap or (p,g,caller) not in product((0,),range(lim),(1,2)):return s
        r[i]=(1,g+1,caller)
    else:
        if (ti,tg,to,caller)!=(i,g,o,o):return s
        if p==1 and op=='retire':r[i]=(2,g,o)
        elif p==2 and op=='settle':r[i]=(3 if g==lim else 0,g,0)
        else:return s
    return (tuple(r),closed,sum(x[0] in (1,2) for x in r))

def explore(n,cap,lim,mutant=''):
    initial=(((0,0,0),)*n,False,0); seen={initial};q=deque([initial]);c=Counter()
    actions=[('close',-1,0,-1,0,0)]
    for i in range(-1,n+1):
        actions += [('alloc',i,o,-1,0,0) for o in range(3)]
        actions += [(op,i,caller,ti,tg,to) for op,caller,ti,tg,to in product(('retire','settle'),range(3),range(-1,n+1),range(lim+2),range(3))]
    while q:
        s=q.popleft(); slots,closed,busy=s
        need(busy==sum(p in (1,2) for p,g,o in slots) and 0<=busy<=cap,'credit invariant')
        for p,g,o in slots:
            need(0<=g<=lim and (p in (1,2))==(o>0) and (p!=0 or g<lim) and (p!=3 or g==lim),'local invariant')
        for a in actions:
            c['transitions']+=1
            t=candidate(s,a,cap,lim,mutant); ref=oracle(s,a,cap,lim)
            if t!=ref: return ('counterexample',s,a,t,ref)
            if t!=s:
                c['accepted']+=1
                if t not in seen:seen.add(t);q.append(t)
            op,i,caller,ti,tg,to=a
            if 0<=i<n:
                p,g,o=slots[i]
                if p==2 and op=='settle' and caller==to==o and tg==g:
                    if ti!=i and t==s:c['foreign_slot_denied']+=1
                    if ti==i and closed and t!=s:c['closed_settlement']+=1
                if p==2 and op=='settle' and ti==i and caller==to==o and tg<g and t==s:c['stale_denied']+=1
    c['states']=len(seen);return c

if __name__=='__main__':
    total=Counter();profiles=0
    for n in range(3):
        for cap in range(n+1):
            for lim in range(1,4):
                r=explore(n,cap,lim);need(isinstance(r,Counter),str(r));total.update(r);profiles+=1
    need(total['foreign_slot_denied'] and total['stale_denied'] and total['closed_settlement'],'vacuous controls')
    print('BOUNDED_PASS',profiles,dict(sorted(total.items())))
    for m in ('capacity','slot','generation','owner','early_refund'):
        r=explore(2,1,2,m);need(isinstance(r,tuple),f'undetected {m}');print('MUTANT_DETECTED',m,r[2])
