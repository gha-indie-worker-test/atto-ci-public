"""Bounded STOP-only aggregate reference; no runtime or scheduler fairness proof.
Exhaust all invariant states for small capacity, carrier and accepted-task counts.
Every progress transition must reduce rank; stutters are excluded from the bound.
"""
from dataclasses import dataclass, replace
from itertools import product
from functools import lru_cache

@dataclass(frozen=True)
class S:
    q: int; r: int; d: int; o: int; done: int; retired: int
    w: int; p: int; returned: bool

def valid(s, accepted, cap, carriers):
    return (min(s.q,s.r,s.d,s.o,s.done,s.retired,s.w,s.p)>=0
            and s.q<=cap and s.w<=carriers and s.r+s.p<=s.w
            and s.q+s.r+s.d+s.o+s.done+s.retired==accepted
            and (not s.returned or (s.q==0 and s.d==0)))

def rank(s):
    return 2*s.q+s.r+s.d+s.o+s.w+s.p+int(not s.returned)

def physical(s):
    return not (s.q+s.r+s.d+s.o+s.w+s.p)

def edges(s, fault=''):
    if s.q and s.p:
        yield 'claim',replace(s,q=s.q-1,r=s.r+1,p=s.p-1)
    if s.q and not s.returned:
        yield 'remove-own',replace(s,q=s.q-1,d=s.d+1)
    if s.q:
        yield 'remove-other',replace(s,q=s.q-1,o=s.o+1)
    if s.d or fault=='double-settle':
        yield 'settle-own',replace(s,d=s.d-1,retired=s.retired+1)
    if s.o:
        yield 'settle-other',replace(s,o=s.o-1,retired=s.retired+1)
    if s.r:
        yield 'finish',replace(s,r=s.r-1,done=s.done+1)
    if s.p:
        yield 'abandon',replace(s,p=s.p-1)
    if s.w>s.r+s.p or (fault=='early-exit' and s.w):
        yield 'exit',replace(s,w=s.w-1)
    if not s.returned and not s.q and (not s.d or fault=='early-return'):
        yield 'return',replace(s,returned=True)
    if fault=='late-publication':
        yield 'late-publish',replace(s,q=s.q+1)
    if fault=='refund-on-remove' and s.q:
        yield 'remove-refund',replace(s,q=s.q-1,retired=s.retired+1)
    if fault=='block-sibling-drain' and s.o and not (s.q+s.r+s.d+s.w+s.p):
        # This separate mutant is evaluated by dropping settlement below.
        pass

def transitions(s,fault):
    return tuple((op,t) for op,t in edges(s,fault)
                 if not (fault=='block-sibling-drain' and op=='settle-other'))

def require(ok,msg):
    if not ok: raise ValueError(msg)

def check(s,t,op,A,C,W):
    require(valid(t,A,C,W),'invariant')
    require(rank(t)<rank(s),'rank')
    require(not s.returned or t.returned,'return monotonicity')
    require(not physical(s) or physical(t),'physical monotonicity')
    require(t.q<=s.q,'queue monotonicity')
    if op in ('remove-own','remove-other','remove-refund'):
        require(t.d+t.o==s.d+s.o+1 and t.retired==s.retired,'removal retains receipt debt')

def states(A,C,W):
    for q,r,d,o,done in product(range(A+1),repeat=5):
        retired=A-q-r-d-o-done
        if retired<0: continue
        for w,p,returned in product(range(W+1),range(W+1),(False,True)):
            s=S(q,r,d,o,done,retired,w,p,returned)
            if valid(s,A,C,W): yield s

def explore(fault=''):
    ns=ne=term=profiles=0; maxrank=0; witness=set()
    for A,C,W in product(range(5),range(1,4),range(1,4)):
        profiles+=1
        universe=tuple(states(A,C,W)); known=set(universe)
        @lru_cache(None)
        def longest(s):
            succ=transitions(s,fault)
            if not succ:
                require(rank(s)==0,'nonterminal deadlock')
                return 0
            for op,t in succ:
                check(s,t,op,A,C,W)
                require(t in known,'state closure')
            return 1+max(longest(t) for _,t in succ)
        for s in universe:
            ns+=1; maxrank=max(maxrank,rank(s))
            succ=transitions(s,fault); ne+=len(succ);term+=not succ
            try:
                require(longest(s)==rank(s),'rank bound not tight')
                require((rank(s)==0)==(physical(s) and s.returned),'terminal equivalence')
            except ValueError as e:
                return False,str(e),(A,C,W),s
            if s.w==0 and s.d: witness.add('workers-exited-with-own-debt')
            if s.returned and s.o: witness.add('returned-with-sibling-debt')
            if physical(s) and not s.returned: witness.add('physical-before-return')
    return True,profiles,ns,ne,term,maxrank,sorted(witness)

if __name__=='__main__':
    result=explore();print('BASE',result);require(result[0] and len(result[-1])==3,'baseline')
    for f in ('double-settle','early-exit','early-return','late-publication','refund-on-remove','block-sibling-drain'):
        result=explore(f);print('MUTANT',f,result);require(not result[0],f+' survived')
