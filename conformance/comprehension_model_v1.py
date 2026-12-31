"""Bounded host model, not an Atto compiler or ownership proof."""
from itertools import product

def lower(xs, ys, mask, cap, fail):
    live=[]; trace=[]; created=[]; dropped=[]
    try:
        for i,x in enumerate(xs):
            trace.append(('source',i))
            for j,y in enumerate(ys):
                trace.append(('guard',i,j))
                if not mask[(x+y)%2]: continue
                trace.append(('project',i,j))
                if len(created)==fail: raise ValueError('projection')
                token=(i,j,x,y); created.append(token)
                if len(live)==cap:
                    dropped.append(token); raise ValueError('capacity')
                live.append(token)
        return live,trace,created,dropped,None
    except ValueError as e:
        dropped.extend(reversed(live)); return [],trace,created,dropped,str(e)

def check():
    n=0
    seqs=[p for k in range(4) for p in product(range(2),repeat=k)]
    for xs,ys,mask,cap,fail in product(seqs,seqs,product([False,True],repeat=2),range(10),range(11)):
        expected=[(i,j,x,y) for i,x in enumerate(xs) for j,y in enumerate(ys) if mask[(x+y)%2]]
        out,trace,created,dropped,error=lower(xs,ys,mask,cap,fail)
        assert len(set(created))==len(created)
        assert sorted(created)==sorted(out+dropped)
        assert len(set(dropped))==len(dropped)
        if len(expected)<=cap and len(expected)<=fail:
            assert error is None and out==expected and not dropped
            assert trace==[event for i,x in enumerate(xs) for event in [('source',i)]+[e for j,y in enumerate(ys) for e in ([('guard',i,j),('project',i,j)] if mask[(x+y)%2] else [('guard',i,j)])]]
        else:
            assert error==('projection' if fail<=cap else 'capacity') and not out
            assert created==expected[:min(fail,cap+1)]
            assert dropped==list(reversed(created))
        n+=1
    print(f'{n} bounded host cases passed')
if __name__=='__main__': check()
