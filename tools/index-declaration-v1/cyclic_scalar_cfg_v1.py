#!/usr/bin/env python3
"""Typed cyclic CFG receipt validation and bounded execution, not a compiler proof."""
import hashlib
import json
import pathlib
import subprocess
import sys
import tempfile

def need(ok, message):
    if not ok: raise ValueError(message)

def unique(items):
    d={}
    for k,v in items:
        need(k not in d,"duplicate JSON key")
        d[k]=v
    return d

MIN, MAX=-(1<<63),(1<<63)-1
def i64(s):
    need(type(s) is str and len(s)<=20,"integer encoding")
    v=int(s)
    need(str(v)==s and MIN<=v<=MAX,"integer range")
    return v

def evaluate(raw, producer, source, unit):
    need(0<len(raw)<=1048576,"receipt budget")
    doc=json.loads(raw.decode("utf8","strict"),object_pairs_hook=unique)
    need(doc["schema"]=="atto-index-scalar-cfg-v1" and doc["scope"]=="normal-flow-scalar-ssa","schema")
    need(doc["producer"]=="atto-source."+producer and doc["unit"]==unit and doc["source_sha256"]==hashlib.sha256(source).hexdigest(),"identity")
    # Loop fixtures have exactly one closed entry; reject everything outside it.
    need(len(doc["functions"])==1,"function inventory")
    f=doc["functions"][0]
    need(f["name"]=="main" and f["params"]==[] and f["ret"]=="int","entry signature")
    blocks={}
    defs={}
    for b in f["blocks"]:
        bid=b["id"]
        need(type(bid) is str and bid not in blocks,"block identity")
        blocks[bid]=b
        for pos,o in enumerate(b["params"]+b["ops"]):
            ident=o["id"]
            need(type(ident) is int and 0<=ident<65536 and ident not in defs and o["type"] in ("int","bool"),"definition")
            defs[ident]=(bid,pos,o["type"])
    entry=f["entry"]
    need(0<len(blocks)<=128 and 0<len(defs)<=4096 and entry in blocks and not blocks[entry]["params"],"inventory")
    preds={b:set() for b in blocks}
    succ={b:[] for b in blocks}
    for bid,b in blocks.items():
        t=b["term"]
        need(t["op"] in ("jump","branch","return"),"terminator")
        for e in ([t["edge"]] if t["op"]=="jump" else [t["yes"],t["no"]] if t["op"]=="branch" else []):
            target=e["target"]
            need(target in blocks and type(e["args"]) is list and len(e["args"])==len(blocks[target]["params"]),"edge signature")
            need(target!=entry,"entry reentered")
            preds[target].add(bid);succ[bid].append(target)
    live=set(); todo=[entry]
    while todo:
        bid=todo.pop()
        if bid not in live: live.add(bid);todo.extend(succ[bid])
    need(live==set(blocks),"unreachable block")
    dom={b:({entry} if b==entry else set(live)) for b in blocks}
    change=True
    while change:
        change=False
        for b in blocks:
            if b==entry: continue
            d={b}|set.intersection(*(dom[p] for p in preds[b]))
            if d!=dom[b]: dom[b]=d;change=True
    uses=0
    def use(ident,b,pos,t):
        nonlocal uses
        uses+=1
        need(uses<=16384 and type(ident) is int and ident in defs,"use inventory")
        where,at,ty=defs[ident]
        need(ty==t and (at<pos if where==b else where in dom[b]),"use type/dominance")
    arith={"CheckedAdd":lambda x,y:x+y,"CheckedSubtract":lambda x,y:x-y,"CheckedMultiply":lambda x,y:x*y}
    compare={"EqualI64":lambda x,y:x==y,"NotEqualI64":lambda x,y:x!=y,"LessThanI64":lambda x,y:x<y,"GreaterThanI64":lambda x,y:x>y}
    for bid,b in blocks.items():
        n=len(b["params"])
        for pos,o in enumerate(b["ops"],n):
            op=o["op"]
            if op=="ConstantI64": need(o["type"]=="int","constant type");i64(o["integer"])
            elif op=="ConstantBool": need(o["type"]=="bool" and type(o["boolean"]) is bool,"bool constant")
            elif op in arith or op in compare:
                need(o["type"]==("int" if op in arith else "bool"),"result type")
                use(o["left"],bid,pos,"int");use(o["right"],bid,pos,"int")
            else: raise ValueError("unsupported opcode "+op)
        t=b["term"];pos=n+len(b["ops"])
        if t["op"]=="return":use(t["value"],bid,pos,"int")
        if t["op"]=="branch":use(t["condition"],bid,pos,"bool")
        for e in ([t["edge"]] if t["op"]=="jump" else [t["yes"],t["no"]] if t["op"]=="branch" else []):
            for x,p in zip(e["args"],blocks[e["target"]]["params"]):use(x,bid,pos,p["type"])
    # Snapshot every edge operand before installing any successor parameter.
    values={}; incoming=[]; current=entry; fuel=16384; backedges=0
    while True:
        b=blocks[current];fuel-=1;need(fuel>=0,"execution budget")
        for p,v in zip(b["params"],incoming):values[p["id"]]=v
        for o in b["ops"]:
            fuel-=1;need(fuel>=0,"execution budget")
            op=o["op"]
            if op=="ConstantI64":v=i64(o["integer"])
            elif op=="ConstantBool":v=o["boolean"]
            else:
                lhs,rhs=values[o["left"]],values[o["right"]]
                v=(arith if op in arith else compare)[op](lhs,rhs)
                if op in arith:need(MIN<=v<=MAX,"overflow")
            values[o["id"]]=v
        t=b["term"]
        if t["op"]=="return":return values[t["value"]],backedges
        e=t["edge"] if t["op"]=="jump" else t["yes"] if values[t["condition"]] else t["no"]
        incoming=[values[x] for x in e["args"]]
        if e["target"] in dom[current]:backedges+=1
        current=e["target"]

def main():
    producer,*command=sys.argv[1:]
    need(producer in ("rs","net","js") and command,"usage: rs|net|js COMPILER [ARGS]")
    count=0
    with tempfile.TemporaryDirectory() as d:
        p=pathlib.Path(d)/"loop.atto"
        for n in (0,1,2,3,7,16):
            for a,b in ((7,9),(9,7),(0,42),(42,42)):
                source=(f"fnc main(): int {{ let int i = {n}; let int a = {a}; let int b = {b}; "
                        "while i != 0 { val int old = a; a = b; b = old; i = i - 1; } return a; }").encode()
                if producer=="js":
                    source=(f"pub fnc main(): int {{ let int i = {n}; let int a = {a}; let int b = {b}; "
                            "while i neq 0 do const old=a; set a=b; set b=old; set i=i-1; done return a; }").encode()
                p.write_bytes(source)
                unit="logical/loop"
                def run():
                    q=subprocess.run([*command,"--index-cfg-v1",str(p),unit],capture_output=True,timeout=60)
                    need(q.returncode==0,q.stderr.decode(errors="replace")[-2000:])
                    return q.stdout
                raw=run()
                need(raw==run(),"nondeterminism")
                value,backedges=evaluate(raw,producer,source,unit)
                need(value==(b if n%2 else a),"parallel slot semantics")
                need(backedges==n,"loop trip count")
                count+=1
        need(count==24,"incomplete corpus")
    print(f"CYCLIC_CFG_PASS producer={producer} cases={count} replays={count}")

if __name__=="__main__":main()
