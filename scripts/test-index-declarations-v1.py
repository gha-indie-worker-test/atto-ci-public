"""Real direct-CIL compiler CLI, not a mock or source parser."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

project = "compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj"
subprocess.run(["dotnet", "build", project, "-c", "Release"], check=True, timeout=180)
compiler = Path(project).parent / "bin/Release/net8.0/Atto.Cil.Compiler.dll"
chain = b"fnc increment(int input): int { return input + 1; }\nfnc twice(int input): int { return input + input; }\nfnc main(): int { return twice(increment(10)); }\n"
expected_digest = "0f1e58f6498709a43f27e086211ab9cf9290ea8b01ec2c7678326669c1472ea6"
assert hashlib.sha256(chain).hexdigest() == expected_digest

def run(*args):
    return subprocess.run(["dotnet", str(compiler), *map(str,args)], capture_output=True, timeout=30)

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    src = root / "main.atto"
    src.write_bytes(chain)
    first = run(src, root / "first.dll")
    assert first.returncode == 0, first.stderr
    indexed = run("--index-facts-v1", src, "src/scalar_chain.atto")
    assert indexed.returncode == 0, indexed.stderr
    assert indexed.stderr == b""
    head, *records = [json.loads(line) for line in indexed.stdout.splitlines()]
    assert head["schema"] == "atto-index-facts-v1"
    assert head["compiler"] == "atto-source.net"
    assert head["source_sha256"] == expected_digest and head["unit"] == "src/scalar_chain.atto"
    assert head["outcome"] == "accepted" and head["precision"] == "none"
    fs = [x for x in records if x["kind"] == "function"]
    bs = [x for x in records if x["kind"] == "binding"]
    assert len(records) == 5
    assert [(x["id"],x["qname"],x["arity"],x["owner"],x["ret"],x["suspends"]) for x in fs] == [
        ("increment/1","increment",1,"top","int",False),
        ("twice/1","twice",1,"top","int",False),("main/0","main",0,"top","int",False)]
    assert all(x["coverage"] == "partial" and x["gaps"] and x["rejected"] is None for x in fs)
    assert [(x["id"],x["fn"],x["name"],x["type"],x["param_index"],x["mutable"],x["role"]) for x in bs] == [
        ("increment/1#input@0","increment/1","input","int",0,False,"param"),
        ("twice/1#input@0","twice/1","input","int",0,False,"param")]
    assert indexed.stdout == run("--index-facts-v1",src,"src/scalar_chain.atto").stdout
    # Ordinary CIL metadata may include PE time stamps; do not claim binary
    # reproducibility until the compiler's ordinary deterministic build gate.
    second = run(src, root / "second.dll")
    assert second.returncode == 0, second.stderr
    assert (root / "first.dll").read_bytes()[:2] == b"MZ"
    assert (root / "second.dll").read_bytes()[:2] == b"MZ"
    for unit in ['src/é.atto','src/模块.atto','src/a b.atto','src/a"b.atto','é'*509+'.atto','é'*510+'.atto','src/no_suffix','main.ores','src/日本😀','x'*4096]:
        result = run("--index-facts-v1",src,unit)
        assert result.returncode == 0, (unit,result.stderr)
        assert json.loads(result.stdout.splitlines()[0])["unit"] == unit
    for bad in ["../main.atto","/main.atto","src//main.atto","src/a:b.atto","a\\b.atto","","src/.","src/..","a\u0085.atto"]:
        output = run("--index-facts-v1",src,bad)
        assert output.returncode != 0 and not output.stdout, bad
    for bad in [
        b"fnc duplicate(int x, int x): int { return x; } fnc main(): int { return 0; }",
        b"fnc hidden(): int { return missing; } fnc main(): int { return 0; }",
        b"fnc main(): int { return true; }",
        b"fnc f(int x): int { return x; } fnc f(int y): int { return y; } fnc main(): int { return 0; }",
        b"use namespace demo; fnc main(): int { return 0; }",
        b"fnc main(): int { stdio.println(1); return 0; }",
        b"\xef\xbb\xbf" + chain, chain + b"\xff", chain + b"\x00",
    ]:
        src.write_bytes(bad)
        result = run("--index-facts-v1",src,"main.atto")
        assert result.returncode != 0 and not result.stdout, bad
print("NET_INDEX_DECLARATIONS_V1_PARTIAL_PASS")
