"""Bounded abstract scalar-leaf expansion, not Rust compiler execution."""
from itertools import product

def add(a,b,limit,defect=None):
    if a is None or b is None:
        return 0 if defect=='erase-unsupported' else None
    total=a+b
    if defect=='wrap': total &= 7
    if defect=='dedup': total=a if a==b else total
    if defect=='inclusive': return total if total<limit else None
    return total if total<=limit and total<=7 else None

def check():
    cases=0; mutants={k:0 for k in ('erase-unsupported','wrap','dedup','inclusive')}
    for limit in range(1,8):
        # Each child is either unsupported or already admitted under this limit.
        inputs=[None,*range(limit+1)]
        for a,b,c in product(inputs,repeat=3):
            want=None if None in (a,b,c) or a+b+c>limit else a+b+c
            assert add(add(a,b,limit),c,limit)==want
            for defect in mutants:
                mutants[defect]+=add(add(a,b,limit,defect),c,limit,defect)!=want
            cases+=1
    assert all(mutants.values()),mutants
    print({'cases':cases,'mutants':mutants})
if __name__=='__main__': check()
