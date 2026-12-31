"""Standalone bounded reference, not a compiler or weak-memory proof."""
from collections import deque
from itertools import combinations_with_replacement

# Each worker: idle, live, released-complete, released-failed.
# Phase: open, aborted, closing, reclaimed. Two epochs max.
# Published epochs stored explicitly, so aborted phases cannot publish.
INITIAL=(0,'open',(0,0),())

def successors(s, mutant=None):
    e,phase,workers,pub=s
    for i,w in enumerate(workers):
        def replace(v): return workers[:i]+(v,)+workers[i+1:]
        if phase=='open' and w==0:
            yield f'grant {i}',(e,phase,replace(1),pub)
        if w==1 and phase!='reclaimed':
            if phase=='open':
                yield f'complete {i}',(e,phase,replace(2),pub)
            yield f'fail/drain {i}',(e,'aborted' if phase=='open' else phase,replace(3),pub)
    if phase=='open':
        yield 'abort',(e,'aborted',workers,pub)
        yield 'close',(e,'closing',workers,pub)
        if (workers==(2,2) or (mutant=='early_publish' and 2 in workers)) and e<2:
            yield 'publish',(e+1,'open',(0,0),pub+(e,))
    if phase in ('aborted','closing') and (1 not in workers or mutant=='early_reclaim'):
        yield 'reclaim',(e,'reclaimed',workers,pub)

def violation(s,action,t):
    e,phase,w,pub=s
    if action=='publish' and (phase!='open' or w!=(2,2)):
        return 'publication without all workers complete'
    if t[1]=='reclaimed' and 1 in t[2]:
        return 'reclamation with outstanding loan'
    if t[3]!=tuple(range(t[0])):
        return 'publication epoch conservation'
    if phase=='reclaimed': return 'transition from reclaimed phase'

def explore(mutant=None):
    q=deque([INITIAL]); traces={INITIAL:()}; edges=0
    while q:
        s=q.popleft()
        for action,t in successors(s,mutant):
            edges+=1
            err=violation(s,action,t)
            if err: return len(traces),edges,err,traces[s]+(action,)
            if t not in traces:
                traces[t]=traces[s]+(action,); q.append(t)
    return len(traces),edges,None,()

def partition_check():
    # All nonempty half-open integer intervals in a 6-element slab.
    ranges=[(lo,hi) for lo in range(6) for hi in range(lo+1,7)]
    cases=0
    for a,b in combinations_with_replacement(ranges,2):
        disjoint=a[1]<=b[0] or b[1]<=a[0]
        actual=not(set(range(*a)) & set(range(*b)))
        if disjoint!=actual: raise RuntimeError((a,b))
        cases+=1
    return cases

if __name__=='__main__':
    print('partition cases:',partition_check())
    normal=explore(); print('normal:',normal)
    if normal[2] is not None: raise RuntimeError(normal)
    for mutant in ('early_publish','early_reclaim'):
        result=explore(mutant); print(mutant,':',result)
        if result[2] is None: raise RuntimeError('mutant survived: '+mutant)
