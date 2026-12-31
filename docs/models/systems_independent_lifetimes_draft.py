"""Abstract atomic move between independently terminating owners.
No shared backing, concurrency implementation, or compiler refinement claim.
"""
from collections import deque

def successors(s):
    a,b,owner,drops=s
    if a and b and owner==1:
        yield (a,b,2,drops)
    if a:
        yield (False,b,3 if owner==1 else owner,drops+int(owner==1))
    if b:
        yield (a,False,3 if owner==2 else owner,drops+int(owner==2))

def verify():
    q=deque([(True,True,1,0)])
    seen=set()
    edges=0
    while q:
        s=q.popleft()
        if s in seen: continue
        seen.add(s)
        a,b,o,d=s
        assert d==int(o==3)
        assert o!=1 or a
        assert o!=2 or b
        if not a and not b: assert o==3
        for t in successors(s):
            if o==2 and a and not t[0]:
                assert t[2]==2 and t[3]==d
            edges+=1
            q.append(t)
    return len(seen),edges

if __name__=="__main__":
    print(verify())
