#!/usr/bin/env python3
"""Require real shared source admission and guest execution; no rewritten fixtures."""
import argparse, hashlib, json, pathlib, subprocess, tempfile
p=argparse.ArgumentParser()
p.add_argument("--profile", choices=["java-jvm","rust-wasm","javascript","forge"],required=True)
p.add_argument("--compiler",required=True)
p.add_argument("--fixtures",type=pathlib.Path,required=True)
a=p.parse_args()
root=a.fixtures.resolve()
compiler=str(pathlib.Path(a.compiler).resolve())
manifest=json.loads((root/"manifest.json").read_text())
if manifest["format"]!="atto.closed-match-common.v1-candidate" or manifest["status"]!="AUTHORED_NOT_EXECUTED":
    raise RuntimeError("manifest identity")
def run(args):
    return subprocess.run(args,capture_output=True,timeout=60)
def checked(args):
    r=run(args)
    if r.returncode: raise RuntimeError((args,r.returncode,r.stderr.decode(errors="replace")))
    return r.stdout
def require(ok,detail):
    if not ok: raise RuntimeError(detail)
js="""import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';
const c=await import(pathToFileURL(process.argv[1]));
const source=await readFile(process.argv[2],'utf8');
const opts={stdout:true};
const esm=c.compileProgramV2(source,opts);
process.stdout.write(esm);"""
jsrun="""import {pathToFileURL} from 'node:url';
const m=await import(pathToFileURL(process.argv[1]));let output='';
const hasStdout=process.argv[2]==='yes';
const value=hasStdout?m.main(s=>{output+=s;}):m.main();
if(typeof value!=='bigint')throw Error('non-integer result');
process.stdout.write(JSON.stringify({value:String(value),stdout:output}));"""
wasmrun="""import {readFile} from 'node:fs/promises';
const mod=await WebAssembly.compile(await readFile(process.argv[1]));
let instance,output='';
const imports=WebAssembly.Module.imports(mod);
for(const i of imports)if(i.module!=='atto'||i.name!=='print_str'||i.kind!=='function')throw Error('unexpected import');
instance=await WebAssembly.instantiate(mod,{atto:{print_str:(ptr,len)=>{
output+=new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(instance.exports.memory.buffer,ptr,len));
}}});
const value=instance.exports.main();
if(typeof value!=='bigint'||instance.exports.panic_code.value!==0)throw Error('guest result or panic');
process.stdout.write(JSON.stringify({value:String(value),stdout:output}));"""
wanted={
 "java-jvm":{"nonexhaustive-inner.atto":("non-exhaustive","nonexhaustive"),"wrong-inner-result.atto":("value match arm has type INT but expected BOOL")},
 "rust-wasm":{"nonexhaustive-inner.atto":("E_MATCH",),"wrong-inner-result.atto":("E_TYPE",)},
 "javascript":{"nonexhaustive-inner.atto":("exhaustive",),"wrong-inner-result.atto":("boolean value cannot be used as non-bool",)},
 "forge":{"wrong-inner-result.atto":("Boolean is not an int",)}
}
with tempfile.TemporaryDirectory() as td:
    work=pathlib.Path(td)
    count=0
    for c in manifest["cases"]:
        src=root/c["path"]
        data=src.read_bytes()
        blob=hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()
        require(blob==c["git_blob_sha1"],("blob mismatch",src))
        if a.profile not in c["profiles"]: continue
        expected=c["expected"]
        artifact=work/(src.stem+{"java-jvm":".none","rust-wasm":".wasm","javascript":".mjs","forge":".s"}[a.profile])
        if a.profile=="java-jvm":
            result=run([compiler,"--strict-atto-standalone","--check",str(src)])
        elif a.profile=="rust-wasm":
            result=run([compiler,str(src),"-o",str(artifact)])
        elif a.profile=="javascript":
            result=run(["node","--input-type=module","-e",js,compiler,str(src)])
            if result.returncode==0 and result.stdout: artifact.write_bytes(result.stdout)
        else:
            result=run([compiler,"emit-call-asm","x86_64",str(src)])
            if result.returncode==0 and result.stdout: artifact.write_bytes(result.stdout)
        if expected["kind"]=="compile_reject":
            err=(result.stdout+result.stderr).decode(errors="replace")
            require(result.returncode>0 and not artifact.exists() and any(s in err for s in wanted[a.profile][c["path"]]),("expected semantic denial",c["path"],result.returncode,err))
            if a.profile in ("javascript","forge"): require(not result.stdout,("unexpected emitted bytes",src))
            print("COMMON_MATCH_DENIAL",a.profile,c["path"],blob,flush=True)
        else:
            require(result.returncode==0,("compile failure",src,result.stderr.decode(errors="replace")))
            if a.profile=="java-jvm":
                execution=run([compiler,"--strict-atto-standalone",str(src)])
                actual={"value":str(execution.returncode),"stdout":execution.stdout.decode("utf-8")}
                require(execution.returncode==expected["value"],execution.stderr.decode(errors="replace"))
            else:
                require(artifact.is_file() and artifact.stat().st_size>0,("missing artifact",src))
                if a.profile=="rust-wasm":
                    actual=json.loads(checked(["node","--input-type=module","-e",wasmrun,str(artifact)]))
                elif a.profile=="javascript":
                    actual=json.loads(checked(["node","--input-type=module","-e",jsrun,str(artifact),"yes" if expected["stdout"] else "no"]))
                else:
                    driver=work/"driver.c"; exe=work/"guest"
                    driver.write_text('#include <stdint.h>\n#include <inttypes.h>\n#include <stdio.h>\nstruct outcome { int64_t value; uint64_t tag,effect; };\nextern void oresforge_entry_effect(struct outcome*);\nint main(void){struct outcome o={-1,UINT64_MAX,UINT64_MAX};oresforge_entry_effect(&o);if(o.tag||o.effect)return 2;printf("%" PRId64,o.value);return 0;}\n')
                    checked(["cc","-std=c11","-Wall","-Wextra","-Werror",str(driver),str(artifact),"-o",str(exe)])
                    actual={"value":checked([str(exe)]).decode(),"stdout":""}
            require(actual=={"value":str(expected["value"]),"stdout":expected["stdout"]},("guest mismatch",src,actual,expected))
            print("COMMON_MATCH_GUEST_PASS",a.profile,c["path"],blob,actual,flush=True)
        count+=1
    require(count==(2 if a.profile=="forge" else 4),("incomplete profile",count))
    print("COMMON_MATCH_PROFILE_PASS",a.profile,count)
