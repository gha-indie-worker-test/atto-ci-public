"""Finite isolated-message lifecycle model, not runtime refinement.
Wire payload is an independent snapshot; receiver reconstructs fresh backing.
Atomic abstract transitions; one message; no retries or transport failures.
"""
from collections import deque

# sender alive, receiver alive, wire pending, receiver backing live, delivered
INITIAL = (True, True, False, False, False)

def successors(s):
    a,b,w,r,d=s
    if a and b and not w and not d:
        yield "snapshot", (a,b,True,r,d)
    if b and w:
        yield "reconstruct", (a,b,False,True,True)
    if w:
        yield "cancel", (a,b,False,r,d)
    if a:
        yield "sender_exit", (False,b,w,r,d)
    if b:
        yield "receiver_exit", (a,False,False,False,d)

def verify():
    q=deque([INITIAL])
    seen=set()
    edges=0
    while q:
        s=q.popleft()
        if s in seen: continue
        seen.add(s)
        a,b,w,r,d=s
        assert not r or (b and d)
        assert not w or (b and not d)
        for action,t in successors(s):
            if action=="sender_exit":
                assert t[2:]==s[2:]
            if action=="reconstruct":
                assert not d and t[4] and t[3] and not t[2]
            if d:
                assert t[4]
            edges+=1
            q.append(t)
    return len(seen),edges

if __name__=="__main__":
    print(verify())
