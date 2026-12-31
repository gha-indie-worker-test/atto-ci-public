import ctypes as C, itertools, json, random
from pathlib import Path
root=Path(__file__).resolve().parent
lib=C.CDLL(str(root/'staged_mir.so'))
for name,ty in [('input',C.c_int64),('output',C.c_int64),('immediate',C.c_int64),('opcode',C.c_uint32),('destination',C.c_uint32),('source',C.c_uint32)]:
    getattr(lib,name+'_ptr').restype=C.POINTER(ty)
lib.execute.argtypes=[C.c_uint32]*5
lib.execute.restype=C.c_int
MIN=-(1<<63);MAX=(1<<63)-1
rng=random.Random(39)
vals=[MIN,MIN+1,-2,-1,0,1,2,MAX-1,MAX]
counts=[0]*5
cases=[]
def oracle(initial,ops,slots,mask,auth,cut,count):
    if not 1<=slots<=4 or count>8 or mask>>slots or auth>1 or cut>count+1:return 1,initial
    for op,d,s,k in ops[:count]:
        if op>2 or d>=slots or not mask&(1<<d) or (op!=2 and (s>=slots or k!=0)) or (op==2 and s!=0):return 1,initial
    if not auth:return 2,initial
    hist=[]
    def get(i):return next((v for j,v in reversed(hist) if j==i),initial[i])
    for i,(op,d,s,k) in enumerate(ops[:count]):
        if cut==i:return 4,initial
        v=get(s) if op==0 else get(d)+(get(s) if op==1 else k)
        if not MIN<=v<=MAX:return 3,initial
        hist.append((d,v))
    if cut==count:return 4,initial
    return 0,[get(i) for i in range(4)]
def check(initial,ops,slots,mask,auth,cut,count=None):
    if count is None:count=len(ops)
    pad=(ops+[(0,0,0,0)]*8)[:8]
    for i,v in enumerate(initial):lib.input_ptr()[i]=v
    for i,(op,d,s,k) in enumerate(pad):
        lib.opcode_ptr()[i]=op;lib.destination_ptr()[i]=d;lib.source_ptr()[i]=s;lib.immediate_ptr()[i]=k
    want,output=oracle(initial,pad,slots,mask,auth,cut,count)
    got=lib.execute(slots,count,mask,auth,cut)
    actual=[lib.output_ptr()[i] for i in range(4)]
    assert (got,actual)==(want,output),(initial,ops,got,actual,want,output)
    counts[got]+=1
    cases.append([list(map(str,initial)),[[op,d,s,str(k)] for op,d,s,k in pad],[slots,count,mask,auth,cut],want,list(map(str,output))])
for a,b,k in itertools.product(vals,repeat=3):
    for ops in [[(2,0,0,k),(1,1,0,0)],[(0,0,1,0),(2,0,0,k)],[(1,0,0,0),(0,1,0,0)]]:
        for cut in range(4):check([a,b,17,-17],ops,2,3,1,cut)
for _ in range(10000):
    slots=rng.randint(1,4); n=rng.randint(0,8);mask=rng.randrange(1<<slots);auth=rng.randrange(2);cut=rng.randrange(n+2)
    ops=[]
    for i in range(n):
        op=rng.randrange(3);d=rng.randrange(slots);s=rng.randrange(slots) if op!=2 else 0;k=rng.choice(vals) if op==2 else 0
        ops.append((op,d,s,k))
    check([rng.choice(vals) for _ in range(4)],ops,slots,mask,auth,cut)
for op,d,s,k in [(3,0,0,0),(0,4,0,0),(1,0,4,0),(2,0,1,0),(0,0,0,1)]:check([0,1,2,3],[(op,d,s,k)],4,15,1,2)
for slots,mask,auth,cut,count in [(0,0,1,0,0),(5,0,1,0,0),(4,16,1,0,0),(4,15,2,0,0),(4,15,1,2,0),(4,15,1,10,9)]:check([0,1,2,3],[],slots,mask,auth,cut,count)
(root/'cases.json').write_text(json.dumps(cases,separators=(',',':')))
print(json.dumps({'native_cases':len(cases),'statuses':counts}))
