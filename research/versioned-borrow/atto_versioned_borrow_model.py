"""Finite SC reference model, not an implementation or weak-memory proof.
Run: python atto_versioned_borrow_model.py
Two readers, two slots, up to four publications; atomic acquire+pin assumed.
"""
from collections import deque
from dataclasses import dataclass, replace

MAX_VERSION = 4
@dataclass(frozen=True)
class State:
    active: int = 0
    versions: tuple = (0, 0)
    complete: tuple = (True, True)
    readers: tuple = (None, None)
    phase: str = 'idle'
    published: int = 0

def put(t, i, value):
    return t[:i] + (value,) + t[i+1:]

def invariant(s):
    if not s.complete[s.active]: return 'published incomplete state'
    if s.versions[s.active] != s.published: return 'published generation mismatch'
    for r in s.readers:
        if r is not None:
            i, v = r
            if not s.complete[i] or s.versions[i] != v:
                return 'pinned snapshot changed'
    if s.phase == 'idle' and (s.versions[0] != s.versions[1] or not all(s.complete)):
        return 'idle copies not equivalent'
    return None

def transitions(s, fault=None):
    a, b = s.active, 1-s.active
    pinned = any(r is not None and r[0] == b for r in s.readers)
    for j,r in enumerate(s.readers):
        if r is None:
            yield f'acquire {j}', replace(s, readers=put(s.readers,j,(a,s.published)))
        else:
            yield f'release {j}', replace(s, readers=put(s.readers,j,None))
    if s.phase == 'idle' and s.published < MAX_VERSION and not pinned:
        yield 'begin write', replace(s, phase='writing', complete=put(s.complete,b,False))
    if s.phase == 'writing':
        yield 'finish write', replace(s, phase='staged', versions=put(s.versions,b,s.published+1), complete=put(s.complete,b,True))
        yield 'abort write', replace(s, phase='idle', complete=put(s.complete,b,True))
        if fault == 'early_publish':
            yield 'FAULT publish partial', replace(s, active=b, phase='draining', published=s.published+1)
    if s.phase == 'staged':
        yield 'publish', replace(s, active=b, phase='draining', published=s.published+1)
        yield 'abort staged', replace(s, phase='idle', versions=put(s.versions,b,s.published))
    if s.phase == 'draining' and (not pinned or fault == 'early_reuse'):
        v = s.published - 1 if fault == 'bad_replay' else s.published
        yield 'replay old slot', replace(s, phase='idle', versions=put(s.versions,b,v))

def explore(fault=None):
    start=State(); queue=deque([start]); parents={start:None}; edges=0
    while queue:
        s=queue.popleft(); bad=invariant(s)
        if bad:
            trace=[]; cur=s
            while parents[cur] is not None:
                prev,action=parents[cur]; trace.append(action);cur=prev
            return len(parents),edges,bad,list(reversed(trace))
        for label,n in transitions(s,fault):
            edges+=1
            if n not in parents:
                parents[n]=(s,label);queue.append(n)
    return len(parents),edges,None,[]

if __name__=='__main__':
    for fault in (None,'early_publish','early_reuse','bad_replay'):
        states,edges,bad,trace=explore(fault)
        assert (bad is None) == (fault is None), (fault,bad,trace)
        print(f'{fault or "baseline"}: {states} states, {edges} transitions; {bad or "no invariant violation"}')
        if trace: print('  '+ ' -> '.join(trace))
