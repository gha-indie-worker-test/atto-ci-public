#!/usr/bin/env python3
"""Exact conformance source -> direct CIL -> CoreCLR; NativeAOT boundary probe."""
import hashlib,json,os,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
COMPILER="compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj"
HOST="tests/Atto.Cil.Guest.Host/Atto.Cil.Guest.Host.csproj"
GUEST=ROOT/"artifacts/AttoGuest.dll"
def run(*args,expected=0):
    r=subprocess.run(args,cwd=ROOT,capture_output=True,timeout=240)
    assert r.returncode==expected,(args,r.returncode,r.stdout,r.stderr)
    return r
def main():
    import re
    raw=(ROOT/"contracts/closed-matcher-i64-v1.json").read_bytes()
    assert hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()=="883ba9c7a2935a579e54abc835ee59619c1bae09"
    cases=json.loads(raw)["cases"]
    assert len(cases)==len({c["id"] for c in cases})==11
    GUEST.parent.mkdir(exist_ok=True)
    run("dotnet","build",COMPILER,"-c","Release")
    pos=neg=aot=0
    with tempfile.TemporaryDirectory(prefix="atto-net-matcher-") as d:
        folder=Path(d)
        for c in cases:
            p=folder/(c["id"]+".atto")
            p.write_bytes(c["source"].encode("utf-8"))
            assert p.read_bytes()==c["source"].encode("utf-8")
            target=folder/"rejected.dll" if "reject" in c else GUEST
            target.unlink(missing_ok=True)
            args=("dotnet","run","--no-build","-c","Release","--project",COMPILER,"--",str(p),str(target))
            if "reject" in c:
                r=run(*args,expected=2)
                assert not target.exists()
                assert re.search(c["reject"],r.stderr.decode(),re.I),(c["id"],r.stderr)
                neg+=1
            else:
                run(*args)
                assert target.is_file() and target.stat().st_size>0
                run("dotnet","build",HOST,"-c","Release","--no-incremental")
                run("dotnet","run","--no-build","-c","Release","--project",HOST,expected=c["expected"])
                pos+=1
                if c["id"]=="bound64":
                    out=folder/"aot"
                    run("dotnet","publish",HOST,"-c","Release","-r","linux-x64","-p:PublishAot=true","--self-contained","true","-o",str(out))
                    run(str(out/"Atto.Cil.Guest.Host"),expected=c["expected"])
                    aot+=1
    assert (pos,neg,aot)==(7,4,1)
    print(f"NET_SHARED_CLOSED_MATCHER_PASS positive={pos} negative={neg} nativeaot={aot}")
if __name__=="__main__":main()
