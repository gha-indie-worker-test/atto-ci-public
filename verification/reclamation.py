"""Bounded atomic lifetime protocol, not a weak-memory or implementation proof.
Stable control block outlives all calls. Two operation tickets and two pins.
Retirement blocks new work; release remains allowed until physical reclamation.
"""
from collections import deque
from dataclasses import dataclass, replace

@dataclass(frozen=True)
class State:
    retired: bool = False
    reclaimed: bool = False
    ops: int = 0
    pins: int = 0

OPS = [(name, i) for name in ('begin','end','pin','release') for i in range(2)] + [('retire',0),('reclaim',0)]

def step(s, op, mutant=0):
    name, i = op
    bit = 1 << i
    if name == 'begin' and not s.ops & bit and (not s.reclaimed or mutant == 2):
        # Maintenance calls may enter while retired, to release old pins.
        return True, replace(s, ops=s.ops | bit)
    if name == 'end' and s.ops & bit:
        return True, replace(s, ops=s.ops & ~bit)
    if name == 'pin' and s.ops & bit and not s.retired and not s.reclaimed and not s.pins & bit:
        return True, replace(s, pins=s.pins | bit)
    if name == 'release' and s.ops & bit and s.pins & bit and not s.reclaimed:
        return True, replace(s, pins=s.pins & ~bit)
    if name == 'retire' and not s.retired:
        return True, replace(s, retired=True, pins=0 if mutant == 3 else s.pins)
    if name == 'reclaim' and s.retired and not s.reclaimed and not s.pins and (not s.ops or mutant == 1):
        return True, replace(s, reclaimed=True)
    return False, s

def valid(s, op, ok, t):
    if t.reclaimed and (not t.retired or t.ops or t.pins): return False
    if s.reclaimed and not t.reclaimed: return False
    if s.retired and not t.retired: return False
    if not ok and s != t: return False
    if op[0] == 'retire' and s.pins != t.pins: return False
    if op[0] == 'reclaim' and ok and (s.ops or s.pins): return False
    if s.retired and op[0] == 'pin' and ok: return False
    return True

def verify(mutant):
    seen={State()}; q=deque(seen); edges=bad=0; blocked_ops=blocked_pins=reclaimed=0
    while q:
        s=q.popleft()
        for op in OPS:
            ok,t=step(s,op,mutant); edges+=1
            if op[0]=='reclaim' and s.retired and not s.reclaimed:
                blocked_ops+=bool(s.ops and not s.pins and not ok)
                blocked_pins+=bool(s.pins and not ok)
                reclaimed+=ok
            if not valid(s,op,ok,t): bad+=1; continue
            if t not in seen: seen.add(t);q.append(t)
    return len(seen),edges,bad,blocked_ops,blocked_pins,reclaimed

if __name__=='__main__':
    for mode in range(4):
        result=verify(mode)
        print('mode=%d states=%d transitions=%d violations=%d blocked_ops=%d blocked_pins=%d reclaim=%d'%((mode,)+result))
        assert (result[2]==0)==(mode==0)
    assert verify(0)[3]>0 and verify(0)[4]>0 and verify(0)[5]>0
