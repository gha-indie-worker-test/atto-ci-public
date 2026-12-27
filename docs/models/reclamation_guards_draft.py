"""Atomic abstract reclamation model: one object, two readers.
Not a weak-memory or runtime proof. Negative control permits early reclaim.
"""
from collections import deque

def explore(unsafe=False):
    q=deque([(0,0,0)]) # phase published/retired/freed, reader mask, drops
    seen=set()
    edges=0
    while q:
        s=q.popleft()
        if s in seen: continue
        seen.add(s)
        p,m,d=s
        if (p==2 and m) or d!=int(p==2):
            return len(seen),edges,False
        n=[]
        for bit in (1,2):
            if p==0 and not m&bit: n.append((p,m|bit,d))
            if m&bit: n.append((p,m&~bit,d))
        if p==0: n.append((1,m,d))
        if p==1 and (not m or unsafe): n.append((2,m,d+1))
        edges+=len(n)
        q.extend(n)
    return len(seen),edges,True

if __name__=="__main__":
    good=explore()
    bad=explore(True)
    assert good[2] and not bad[2]
    print(good,bad)
