"""Bounded dependent-generator cancellation model; host evidence only."""
from itertools import product

def events(xs, mask):
    for i,x in enumerate(xs):
        yield ("source",i)
        for j in range(x):
            yield ("guard",i,j)
            if mask[j%2]:
                yield ("project",i,j)

def run(xs, mask, stop):
    trace=[]; live=[]; dropped=[]
    for i,x in enumerate(xs):
        if len(trace)==stop: break
        trace.append(("source",i))
        for j in range(x):
            if len(trace)==stop:
                return trace,[],live[::-1],True
            trace.append(("guard",i,j))
            if mask[j%2]:
                if len(trace)==stop:
                    return trace,[],live[::-1],True
                trace.append(("project",i,j))
                live.append((i,j))
        else:
            continue
    else:
        return trace,live,dropped,False
    return trace,[],live[::-1],True

def check():
    n=0
    for length in range(4):
        for xs in product(range(4),repeat=length):
            for mask in product((False,True),repeat=2):
                expected=list(events(xs,mask))
                for stop in range(len(expected)+2):
                    trace,out,dropped,cancelled=run(xs,mask,stop)
                    prefix=expected[:stop]
                    tokens=[e[1:] for e in prefix if e[0]=="project"]
                    assert trace==prefix
                    assert cancelled==(stop<len(expected))
                    assert out==([] if cancelled else tokens)
                    assert dropped==(tokens[::-1] if cancelled else [])
                    n+=1
    print(f"{n} dependent cancellation host cases passed")

if __name__=="__main__":
    check()
