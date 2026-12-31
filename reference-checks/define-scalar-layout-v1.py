"""Independent bounded scalar layout model; not a compiler or ABI test."""
from itertools import product

# (size, alignment), including zero-sized products.
fields = [(0,1),(1,1),(2,1),(8,8),(16,8),(24,8)]
def candidate(items, cap, defect=''):
    cursor=0; alignment=1; offsets=[]
    for size,a in items:
        alignment=max(alignment,a)
        start=cursor if defect=='no-field-align' else cursor+(-cursor%a)
        end=start+size
        if defect=='wrap': end%=256
        if end>cap: return None
        offsets.append(start)
        cursor=end
    end=cursor if defect=='no-tail-align' else cursor+(-cursor%alignment)
    if defect=='wrap': end%=256
    if end>cap or (defect=='exclusive' and end==cap): return None
    return (end,alignment,tuple(offsets))

def oracle(items,cap):
    cursor=0; offsets=[]; alignment=max((a for _,a in items),default=1)
    for size,a in items:
        offset=next((n for n in range(cursor,cap+1) if n%a==0),None)
        if offset is None or offset+size>cap:return None
        offsets.append(offset); cursor=offset+size
    end=next((n for n in range(cursor,cap+1) if n%alignment==0),None)
    return None if end is None else (end,alignment,tuple(offsets))

def main():
    cases=0; admitted=0; denials=0; mutants=dict.fromkeys(['no-field-align','no-tail-align','wrap','exclusive'],0)
    for length in range(5):
        for items in product(fields,repeat=length):
            for cap in [0,1,7,8,15,16,23,24,31,32,63,64,95,96,255]:
                want=oracle(items,cap); got=candidate(items,cap)
                assert want==got,(items,cap,want,got)
                cases+=1
                if got is not None:
                    admitted+=1
                    size,align,off=got
                    assert size<=cap and size%align==0
                    for i,(n,a) in enumerate(items):
                        assert off[i]%a==0 and off[i]+n<=size
                        if i:assert off[i]>=off[i-1]+items[i-1][0]
                else:denials+=1
                for defect in mutants:mutants[defect]+=candidate(items,cap,defect)!=want
    # Explicit near-overflow witness in reduced 8-bit arithmetic.
    for items in [[(248,8),(8,8)],[(255,1),(1,1)],[(255,1),(0,8)]]:
        want=oracle(items,255);assert candidate(items,255)==want;cases+=1;denials+=1
        for defect in mutants:mutants[defect]+=candidate(items,255,defect)!=want
    assert all(mutants.values()),mutants
    print({'cases':cases,'admitted':admitted,'denied':denials,'mutants':mutants})
if __name__=='__main__':main()
