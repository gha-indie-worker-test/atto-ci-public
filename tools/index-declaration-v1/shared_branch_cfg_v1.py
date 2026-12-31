#!/usr/bin/env python3
"""Shared semantic branch cases; surface syntax differs by admitted profile."""
import pathlib,subprocess,sys,tempfile
from cyclic_scalar_cfg_v1 import evaluate,need

def main():
    producer,*command=sys.argv[1:]
    need(producer in ("java","rs","net","cranelift","llvm","js","forge") and command,"compiler/profile")
    count=0
    with tempfile.TemporaryDirectory() as d:
        path=pathlib.Path(d)/"branch.atto"
        for cond in ("true","false"):
            for a in (0,7,42):
                for b in (1,9,42):
                    if producer in ("js","forge"):
                        body=f"return {cond} ? {a} : {b};"
                    elif producer=="java":
                        body=f"return if {cond} then {a} else {b} fi;"
                    elif producer=="cranelift":
                        body=f"if {cond} then return {a}; fi return {b};"
                    else:
                        body=f"if {cond} {{ return {a}; }} else {{ return {b}; }}"
                    source=("fnc main(): int { "+body+" }\n").encode()
                    path.write_bytes(source)
                    unit="logical/branch/日本😀"
                    def run():
                        p=subprocess.run([*command,"--index-cfg-v1",str(path),unit],capture_output=True,timeout=60)
                        need(p.returncode==0,p.stderr.decode(errors="replace")[-2000:])
                        return p.stdout
                    raw=run()
                    need(raw==run(),"receipt nondeterminism")
                    value,backedges=evaluate(raw,producer,source,unit)
                    need(value==(a if cond=="true" else b) and backedges==0,"branch result")
                    need(path.read_bytes()==source,"source changed")
                    count+=1
        need(count==18,"incomplete fixture inventory")
    print(f"SHARED_BRANCH_CFG_PASS producer={producer} cases={count} replays={count}")

if __name__=="__main__":main()
