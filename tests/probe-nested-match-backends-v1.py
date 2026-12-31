#!/usr/bin/env python3
"""Execute immutable fixture bytes using explicit backend-specific CLI adapters.
A generic rejection is not a semantic negative pass. Unsupported ABI is not a pass.
This is a diagnostic probe, not an authenticated receipt or promotion gate.
"""
import argparse, hashlib, json, pathlib, subprocess, tempfile
p=argparse.ArgumentParser()
p.add_argument("--profile", choices=["java-jvm","javascript","rust-wasm-strict","rust-wasm","forge"], required=True)
p.add_argument("--compiler", nargs="+", required=True)
p.add_argument("--fixtures", type=pathlib.Path, required=True)
a=p.parse_args()
root=a.fixtures.resolve()
manifest=json.loads((root/"manifest.json").read_text())
if manifest["format"]!="atto.nested-match-completion.v1-candidate" or manifest["status"]!="AUTHORED_NOT_EXECUTED":
    raise RuntimeError("unexpected fixture manifest identity or status")
def run(cmd):
    try:
        r=subprocess.run(cmd,capture_output=True,timeout=30)
        return {"exit":r.returncode,"stdout":r.stdout.decode("utf-8","replace"),"stderr":r.stderr.decode("utf-8","replace")}
    except subprocess.TimeoutExpired:
        return {"exit":None,"stdout":"","stderr":"TIMEOUT"}
def emit(record):
    print(json.dumps(record,sort_keys=True,ensure_ascii=True),flush=True)
with tempfile.TemporaryDirectory() as d:
    work=pathlib.Path(d)
    for c in manifest["cases"]:
        src=root/c["path"]
        data=src.read_bytes()
        blob=hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()
        if blob!=c["git_blob_sha1"]: raise RuntimeError("source blob mismatch")
        result={"profile":a.profile,"case":c["path"],"blob":blob,"expected":c["expected"]}
        artifact=work/(src.stem+(".mjs" if a.profile=="javascript" else ".wasm" if a.profile.startswith("rust-wasm") else ".s"))
        if a.profile=="java-jvm":
            check=run(a.compiler+["--strict-atto-standalone","--check",str(src)])
        elif a.profile=="javascript":
            check=run(a.compiler+["--program-v2",str(src),"--out="+str(artifact)])
        elif a.profile.startswith("rust-wasm"):
            # Strict verification is currently a quantity-only capability, not
            # a substitute for the default actual compiler admission path.
            mode=["--verify=strict"] if a.profile=="rust-wasm-strict" else []
            check=run(a.compiler+mode+[str(src),"-o",str(artifact)])
        else:
            check=run(a.compiler+["emit-call-asm","x86_64",str(src)])
            if check["exit"]==0 and check["stdout"]: artifact.write_text(check["stdout"])
        result["compile"]=check
        result["artifact_published"]=artifact.is_file()
        if artifact.is_file():
            result["artifact_sha256"]=hashlib.sha256(artifact.read_bytes()).hexdigest()
        expected=c["expected"]
        if check["exit"] is None:
            result["status"]="TIMEOUT"
        elif check["exit"]!=0:
            result["status"]="REJECTED_WITH_ARTIFACT" if artifact.exists() else "REJECTED_UNCLASSIFIED"
            if expected["kind"]=="compile_reject" and a.profile=="java-jvm":
                err=check["stderr"]+check["stdout"]
                wanted={
                  "nested-narrow-reject.atto":("ATTO_STRICT_NUMERIC_LITERAL_OUT_OF_RANGE","ATTO_STRICT_INCOMPATIBLE_EQUALITY_TYPES"),
                  "annotation-widen-reject.atto":("ATTO_STRICT_UNRESOLVED_NUMERIC_WIDTH","ATTO_STRICT_INCOMPATIBLE_EQUALITY_TYPES"),
                  "missing-arm-reject.atto":("non-exhaustive","nonexhaustive")
                }[c["path"]]
                if any(x in err for x in wanted) and not artifact.exists():
                    result["status"]="SEMANTIC_REJECTION_OBSERVED"
        elif a.profile!="java-jvm" and not artifact.exists():
            result["status"]="NO_ARTIFACT_AFTER_ADMISSION"
        elif expected["kind"]=="compile_reject":
            result["status"]="UNEXPECTED_ADMISSION"
        elif a.profile=="java-jvm":
            execution=run(a.compiler+["--strict-atto-standalone",str(src)])
            result["execution"]=execution
            result["status"]="GUEST_OUTPUT_MATCH" if execution["exit"]==0 and execution["stdout"]==expected["stdout"] else "GUEST_MISMATCH"
        elif a.profile=="javascript" and artifact.is_file():
            execution=run(["node","--input-type=module","-e","import {pathToFileURL} from 'node:url'; const m=await import(pathToFileURL(process.argv[1])); if(typeof m.main!=='function') throw Error('missing exported main'); await m.main();",str(artifact)])
            result["execution"]=execution
            result["status"]="GUEST_OUTPUT_MATCH" if execution["exit"]==0 and execution["stdout"]==expected["stdout"] else "GUEST_MISMATCH"
        else:
            result["status"]="ADMITTED_NOT_EXECUTED"
        emit(result)
