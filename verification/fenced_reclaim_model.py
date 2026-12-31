"""Atomic bounded lifecycle model: two operation tickets, two generation-fenced handles.
Not a C++ memory model or a proof of implementation refinement.
"""
from collections import deque
from dataclasses import dataclass, replace

CAP=2
@dataclass(frozen=True)
class State:
    retired: bool=False
    allocated: bool=True
    ops: int=0
    current: int=0
    slots: tuple=(0,-1,-1)
    handles: tuple=((0,-1),(0,-1))  # (generation, slot or -1)

OPS=[(k,i,0) for k in ('begin','end','pin') for i in range(2)] + [('release',i,g) for i in range(2) for g in range(CAP+1)] + [('publish',0,0),('retire',0,0)]

def step(s,op,mutant):
    kind,i,g=op; h=list(s.handles); bit=1<<i
    t=s
    if kind=='begin' and not s.retired and not (s.ops&bit):
        t=replace(s,ops=s.ops|bit)
    elif kind=='end' and s.ops&bit:
        t=replace(s,ops=s.ops&~bit)
    elif kind=='pin' and s.ops and not s.retired and h[i][1]==-1 and h[i][0]<CAP:
        h[i]=(h[i][0]+1,s.current);t=replace(s,handles=tuple(h))
    elif kind=='release' and h[i][1]!=-1 and (g==h[i][0] or mutant==1):
        h[i]=(h[i][0],-1);t=replace(s,handles=tuple(h))
    elif kind=='publish' and s.ops and not s.retired and s.slots[s.current]<CAP:
        occupied={k for _,k in h if k!=-1}
        free=[j for j in range(3) if j!=s.current and (j not in occupied or mutant==2)]
        if not free:return False,s
        slots=list(s.slots);slots[free[0]]=s.slots[s.current]+1;t=replace(s,slots=tuple(slots),current=free[0])
    elif kind=='retire' and not s.retired:t=replace(s,retired=True)
    else:return False,s
    if t.retired and not t.ops and (all(k==-1 for _,k in t.handles) or mutant==3):t=replace(t,allocated=False)
    return True,t

def valid(s,op,ok,t):
    kind,i,g=op
    if t.allocated != (not t.retired or bool(t.ops) or any(k!=-1 for _,k in t.handles)):return False
    if s.retired and not t.retired or not s.allocated and t.allocated:return False
    if not ok:return s==t
    if kind=='release' and g!=s.handles[i][0]:return False
    if kind=='publish':
        if t.slots[t.current]!=s.slots[s.current]+1:return False
        if any(k!=-1 and s.slots[k]!=t.slots[k] for _,k in s.handles):return False
    return True

def run(mutant):
    seen={State()};q=deque(seen);edges=bad=collected=0
    while q:
        s=q.popleft()
        for op in OPS:
            ok,t=step(s,op,mutant);edges+=1
            if not valid(s,op,ok,t):bad+=1;continue
            collected+=s.allocated and not t.allocated
            if t not in seen:seen.add(t);q.append(t)
    return len(seen),edges,bad,collected

if __name__=='__main__':
    for m in range(4):
        n,e,b,c=run(m);print(f'mode={m} states={n} edges={e} violations={b} collection_edges={c}')
        assert (b==0)==(m==0) and c>0
