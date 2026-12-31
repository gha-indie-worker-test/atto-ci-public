"""Independent bounded quarantine/debt transition oracle; no runtime equivalence or liveness claim."""
if not __debug__:
    raise RuntimeError("verification requires Python assertions enabled")

from collections import deque
from dataclasses import dataclass, replace
@dataclass(frozen=True)
class S:
    terminal:int=0; failed:int=0; queued:int=0; live:int=0; revokers:int=0; callback:int=0; notification:int=1; published:int=0; registered:int=1; quarantined:int=0; retired:int=0; admitted:int=0; receipts:int=0
OPS=('admit','claim','finish','discard','reserve','release','cancel','fail','begin_cb','finish_cb','fail_cb','publish','notify','quarantine')
def successors(s,a,r):
    d=s.queued+s.live+s.revokers
    yield replace(s,queued=s.queued+1,admitted=s.admitted+1) if not s.terminal and s.admitted<a else s
    yield replace(s,queued=s.queued-1,live=1) if s.queued and not s.live else s
    yield replace(s,live=0,receipts=s.receipts+1) if s.live else s
    yield replace(s,queued=s.queued-1,receipts=s.receipts+1) if s.queued else s
    yield replace(s,revokers=s.revokers+1) if not s.terminal and s.revokers<r else s
    yield replace(s,revokers=s.revokers-1) if s.revokers else s
    yield replace(s,terminal=1)
    yield replace(s,terminal=1,failed=1) if s.registered and not s.retired else s
    yield replace(s,callback=1) if s.registered and s.terminal and not s.failed and not d and not s.callback and not s.retired else s
    yield replace(s,callback=0,retired=1,registered=0) if s.callback and not s.failed else s
    yield replace(s,callback=0,failed=1,terminal=1) if s.callback else s
    yield replace(s,published=1) if s.terminal and not s.published and not s.live and not s.callback and (s.failed or s.retired) else s
    yield replace(s,notification=0) if s.published and s.notification else s
    yield replace(s,registered=0,quarantined=1) if s.registered and s.terminal and s.failed and not d and not s.callback else s

def explore(a,r):
    seen={S()}; q=deque(seen); edges=changes=0
    while q:
        s=q.popleft()
        assert s.admitted==s.queued+s.live+s.receipts
        assert 0<=s.receipts<=s.admitted<=a and 0<=s.revokers<=r and 0<=s.live<=1
        assert s.registered or not (s.queued+s.live+s.revokers+s.callback)
        assert not s.quarantined or (s.failed and s.terminal and not s.retired and not s.registered)
        assert not s.retired or (s.terminal and not s.failed and not s.registered)
        assert not s.published or (s.terminal and (s.failed or s.retired))
        assert s.notification or s.published
        assert not s.callback or (s.registered and s.terminal and not(s.queued+s.live+s.revokers))
        assert not (s.quarantined and s.retired)
        for op,t in zip(OPS,successors(s,a,r),strict=True):
            edges+=1; changes+=s!=t
            assert t.admitted>=s.admitted and t.receipts>=s.receipts
            assert t.terminal>=s.terminal and t.failed>=s.failed and t.published>=s.published and t.notification<=s.notification
            assert t.registered<=s.registered and t.quarantined>=s.quarantined and t.retired>=s.retired
            assert not s.terminal or (t.admitted==s.admitted and t.revokers<=s.revokers)
            if t not in seen: seen.add(t); q.append(t)
    return len(seen),edges,changes

tot=[0,0,0]
for a in range(1,9):
    for r in range(0,6):
        x=explore(a,r)
        if (a,r)==(3,2): print('reference',x); assert x==(272,3808,804)
        tot=[i+j for i,j in zip(tot,x)]
print('48 bound combinations',tot,'largest',explore(8,5))
