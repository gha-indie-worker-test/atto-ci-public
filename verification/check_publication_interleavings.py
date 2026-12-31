"""Sequentially consistent microstep model, not a proof of the C++ memory model."""
from itertools import permutations
from collections import Counter
from functools import lru_cache
MAX = (1 << 64)-1
# Each worker invocation begins before the first microstep. Two writers, one reader.
# Worker state: phase, accepted, returned version, returned payload.
# Writer phases: acquire/check/write version/write payload/copy result/release.
# Reader phases: acquire/read version/read payload/release.

def check(start, requests, mode):
    expected = set()
    for order in permutations(range(3)):
        v,p = start; out = [None]*3
        for i in order:
            if i == 2:
                out[i] = (v,p)
            else:
                stamp,new,valid = requests[i]
                ok = valid and stamp == v and v != MAX
                if ok: v,p = v+1,new
                out[i] = (ok,v,p)
        expected.add((tuple(out),(v,p)))
    @lru_cache(None)
    def visit(v,p,owner,workers):
        if all(x[0] == 6 for x in workers):
            observed = tuple((a,b) if i==2 else (ok,a,b) for i,(_,ok,a,b) in enumerate(workers))
            return (1, int((observed,(v,p)) not in expected))
        total=bad=0
        for i,(phase,ok,a,b) in enumerate(workers):
            if phase==6: continue
            lock = not ((mode=='reader_unlocked' and i==2) or (mode=='writers_unlocked' and i!=2))
            nv,np,no=v,p,owner
            if phase==0:
                if lock and owner!=-1: continue
                if lock: no=i
            elif i==2:
                if phase==1: a=v
                elif phase==2: b=p
            else:
                stamp,new,valid=requests[i]
                if phase==1: ok=valid and stamp==v and v!=MAX; a=v
                elif phase==2 and ok: nv=a+1
                elif phase==3 and ok: np=new
                elif phase==4: a,b=v,p
            if phase==5 and lock:
                assert owner==i
                no=-1
            nw=list(workers); nw[i]=(phase+1,ok,a,b)
            h,k=visit(nv,np,no,tuple(nw)); total+=h; bad+=k
        return total,bad
    h,b=visit(*start,-1,((0,False,0,0),)*3)
    visit.cache_clear()
    return Counter(histories=h,bad=b)

if __name__=='__main__':
    for mode in ('locked','reader_unlocked','writers_unlocked'):
        total=Counter()
        for v in (0,MAX-1,MAX):
            for stamps in ((v,v),(v,min(v+1,MAX)),(max(0,v-1),v)):
                for flags in ((True,True),(False,True)):
                    total.update(check((v,17),((stamps[0],31,flags[0]),(stamps[1],53,flags[1])),mode))
        print(mode,dict(total),flush=True)
        assert (total['bad']==0) == (mode=='locked')
