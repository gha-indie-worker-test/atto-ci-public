#!/usr/bin/env python3
"""Actual production compiler index facts, with independent binding-level oracle."""
import hashlib
import itertools
import json
from pathlib import Path
import subprocess
import tempfile
import sys

if len(sys.argv) != 2:
    raise SystemExit("usage: test-index-local-lineage.py ORESNET_DLL")
compiler = str(Path(sys.argv[1]).resolve(strict=True))
def require(ok, message):
    if not ok:
        raise AssertionError(message)

def row_binding(name, mutable):
    return {"kind":"binding","id":"main/0#"+name+"@0","fn":"main/0","name":name,
            "type":"int","mutable":mutable,"role":"local","param_index":None,"line":0,"col":0}

def ref(name, access):
    return {"kind":"ref","fn":"main/0","binding":"main/0#"+name+"@0","access":access,
            "line":0,"col":0,"guard":None}

def flow(dst, src, direct):
    return {"kind":"flow","fn":"main/0","dst":("main/0#return" if dst=="return" else "main/0#"+dst+"@0"),
            "src":"main/0#"+src+"@0","rel":"COPIED_FROM" if direct else "DERIVED_FROM",
            "line":0,"col":0,"guard":None}

def facts_for_value(dst, reads, direct):
    return [ref(x,"read") for x in reads]+[flow(dst,x,direct) for x in dict.fromkeys(reads)]

def run(path, unit):
    return subprocess.run(["dotnet",compiler,"--index-facts-v1",str(path),unit],
                          capture_output=True,timeout=30)

def check(src, unit, path, expected):
    path.write_bytes(src.encode("utf-8"))
    a,b=run(path,unit),run(path,unit)
    require(a.returncode==0 and not a.stderr, (unit,a.returncode,a.stderr))
    require(a.stdout==b.stdout and b.returncode==0 and not b.stderr,("nondeterminism",unit))
    rows=[json.loads(x) for x in a.stdout.splitlines()]
    require(rows[0]["unit"]==unit and rows[0]["source_sha256"]==hashlib.sha256(src.encode()).hexdigest(),("identity",unit))
    require(rows[0]["precision"]=="none" and rows[0]["outcome"]=="accepted",("precision",unit))
    require(len(rows)>=2 and rows[1]["kind"]=="function" and rows[1]["id"]=="main/0",("function",unit))
    require(rows[1]["coverage"]=="partial",("coverage",unit))
    require(rows[2:]==expected,("lineage",unit,rows[2:],expected))

with tempfile.TemporaryDirectory(prefix="atto-index-lineage-") as tmp:
    path=Path(tmp)/"main.atto"
    accepted=0
    # Read multiplicity differs from deduplicated lineage. A direct copy is
    # not interchangeable with a derived arithmetic expression.
    exprs=[("x",["x"],True),("y",["y"],True),("x+x",["x","x"],False),
           ("x+y",["x","y"],False),("y+x",["y","x"],False),("-x",["x"],False),
           ("7",[],False),("x*(y+x)",["x","y","x"],False)]
    for (init,reads,direct),(result,ret_reads,ret_direct) in itertools.product(exprs,exprs):
        source=f"pub fnc main(): int {{ let int x = 11; let int y = 7; set x = {init}; return {result}; }}\n"
        expected=[row_binding("x",True),ref("x","write"),row_binding("y",True),ref("y","write")]
        expected+=facts_for_value("x",reads,direct)+[ref("x","write")]
        expected+=facts_for_value("return",ret_reads,ret_direct)
        check(source,f"src/日本😀/lineage-{accepted}.atto",path,expected)
        accepted+=1
    # Explicitly immutable local and type-first constant syntax.
    for decl in ["const int y = x;", "int y = x;"]:
        source=f"pub fnc main(): int {{ let int x = 11; {decl} return y; }}\n"
        expected=[row_binding("x",True),ref("x","write"),row_binding("y",False)]
        expected+=facts_for_value("y",["x"],True)+[ref("y","write")]+facts_for_value("return",["y"],True)
        check(source,f"src/constant-{accepted}.atto",path,expected)
        accepted+=1
    # Accepted source whose body is outside the straight-line relation must
    # discard every provisional row, not leak the first binding or write.
    rollback=[
      "pub fnc main(): int { let int x = 42; if true { return x; } else { return 0; } }\n",
      "pub fnc main(): int { let int x = 42; return x / 1; }\n",
    ]
    for i,source in enumerate(rollback):
        check(source,f"src/rollback-{i}.atto",path,[])
    rejected=0
    for source in [
        "pub fnc main(): int { const int x = 1; set x = 42; return x; }",
        "pub fnc main(): int { let int x = x; return x; }",
        "pub fnc main(): int { let int x = 1; set missing = 42; return x; }",
        "pub fnc main(): int { const int x = 1; const int x = 2; return x; }",
    ]:
        path.write_text(source,encoding="utf-8")
        r=run(path,"src/rejected.atto")
        require(r.returncode==1 and not r.stdout and bool(r.stderr.strip()),("rejected source",source,r))
        rejected+=1
    require((accepted,len(rollback),rejected)==(66,2,4),"coverage")
    print(f"NET_INDEX_LINEAGE_PASS accepted={accepted} rollback={len(rollback)} rejected={rejected} deterministic_replays={accepted+len(rollback)}")
