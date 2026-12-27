#!/usr/bin/env python3
"""Independent bounded normal-flow straight-line CFG oracle; no guest proof."""
import hashlib
import json
import pathlib
import subprocess
import sys
import tempfile

PRODUCERS = ("rs", "java", "llvm", "js", "net", "cranelift", "forge")
COMMON = (
    ("literal", "fnc main(): int { return 42; }\n", 42),
    ("nested", "fnc identity(int x): int { return x; }\nfnc main(): int { return identity(identity(42)); }\n", 42),
    ("ordered", "fnc choose(int a, int b): int { return b; }\nfnc main(): int { return choose(11, 42); }\n", 42),
)
ARITHMETIC = (
    ("add", "fnc calc(int a, int b): int { return a + b; }\nfnc main(): int { return calc(40, 2); }\n", 42),
    ("subtract", "fnc calc(int a, int b): int { return a - b; }\nfnc main(): int { return calc(50, 8); }\n", 42),
    ("multiply", "fnc calc(int a, int b): int { return a * b; }\nfnc main(): int { return calc(6, 7); }\n", 42),
)
MIN, MAX = -(1 << 63), (1 << 63)-1

def require(ok, message):
    if not ok:
        raise ValueError(message)

def pairs(items):
    result = {}
    for k,v in items:
        require(k not in result, "duplicate JSON key")
        result[k] = v
    return result

def integer(s):
    require(type(s) is str and len(s) <= 20, "invalid integer encoding")
    v = int(s)
    require(str(v) == s and MIN <= v <= MAX, "noncanonical integer or overflow")
    return v

def evaluate(raw, producer, source, unit):
    require(0 < len(raw) <= 1048576, "receipt budget")
    doc = json.loads(raw.decode("utf-8", "strict"), object_pairs_hook=pairs)
    require(doc["schema"] == "atto-index-scalar-cfg-v1" and doc["scope"] == "normal-flow-scalar-ssa", "schema/scope")
    require(doc["producer"] == "atto-source."+producer and doc["unit"] == unit, "receipt identity")
    require(doc["source_sha256"] == hashlib.sha256(source).hexdigest(), "source identity")
    require(0 < len(doc["functions"]) <= 65, "function budget")
    funcs = {}
    for f in doc["functions"]:
        name = f["name"]
        require(type(name) is str and name not in funcs and f["ret"] == "int" and all(t == "int" for t in f["params"]) and len(f["params"]) <= 16, "function signature")
        require(len(f["blocks"]) == 1, "outside straight-line profile")
        block = f["blocks"][0]
        require(block["id"] == f["entry"] and not block["params"] and block["term"]["op"] == "return", "block shape")
        require(len(block["ops"]) <= 4096, "definition budget")
        funcs[name] = (f,block)
    require("main" in funcs and funcs["main"][0]["params"] == [], "main signature")
    calls = {name:set() for name in funcs}
    # All functions, including dormant functions, are statically validated.
    for name,(f,block) in funcs.items():
        seen = set()
        argument_slots = set()
        for o in block["ops"]:
            i = o["id"]
            require(type(i) is int and 0 <= i < 65536 and i not in seen and o["type"] == "int", "definition")
            op = o["op"]
            if op == "Argument":
                index = integer(o["integer"])
                require(0 <= index < len(f["params"]) and index not in argument_slots, "argument slot")
                argument_slots.add(index)
            elif op == "ConstantI64":
                integer(o["integer"])
            elif op == "Call":
                target = o["target"]
                require(target in funcs and type(o["args"]) is list and len(o["args"]) == len(funcs[target][0]["params"]), "call signature")
                require(all(type(x) is int and x in seen for x in o["args"]), "call dominance")
                calls[name].add(target)
            elif op in ("CheckedAdd", "CheckedSubtract", "CheckedMultiply"):
                require(all(type(o[k]) is int and o[k] in seen for k in ("left", "right")), "operand dominance")
            else:
                raise ValueError("unsupported opcode "+str(op))
            seen.add(i)
        require(type(block["term"]["value"]) is int and block["term"]["value"] in seen, "return dominance")
    active, done = set(), set()
    def acyclic(name):
        require(name not in active, "recursive call")
        if name in done: return
        active.add(name)
        for target in calls[name]: acyclic(target)
        active.remove(name); done.add(name)
    for name in funcs: acyclic(name)
    fuel = 16384
    def invoke(name, args):
        nonlocal fuel
        _,block = funcs[name]
        values = {}
        for o in block["ops"]:
            fuel -= 1
            require(fuel >= 0, "execution budget")
            op = o["op"]
            if op == "Argument": v = args[integer(o["integer"])]
            elif op == "ConstantI64": v = integer(o["integer"])
            elif op == "Call": v = invoke(o["target"], [values[x] for x in o["args"]])
            else:
                a,b = values[o["left"]], values[o["right"]]
                v = a+b if op == "CheckedAdd" else a-b if op == "CheckedSubtract" else a*b
                require(MIN <= v <= MAX, "checked arithmetic overflow")
            values[o["id"]] = v
        return values[block["term"]["value"]]
    return invoke("main", [])

def main():
    producer, *command = sys.argv[1:]
    require(producer in PRODUCERS and command, "usage: PRODUCER COMPILER [ARGS...]")
    fixtures = COMMON+ARITHMETIC
    count = 0
    with tempfile.TemporaryDirectory() as d:
        path = pathlib.Path(d) / "fixture.atto"
        for name, text, want in fixtures:
            raw = text.encode("utf-8")
            path.write_bytes(raw)
            for unit in ("logical", "src/日本😀/e\u0301"):
                def run():
                    p = subprocess.run([*command, "--index-cfg-v1", str(path), unit],
                                       capture_output=True, timeout=60)
                    require(p.returncode == 0, name+" compiler denial "+p.stderr.decode(errors="replace")[-2000:])
                    return p.stdout
                facts = run()
                require(facts == run(), "nondeterministic receipt")
                require(evaluate(facts, producer, raw, unit) == want, "semantic mismatch")
                require(path.read_bytes() == raw, "source changed")
                print(json.dumps({"producer":producer,"case":name,"unit":unit,"result":want,
                    "source_sha256":hashlib.sha256(raw).hexdigest(),"cfg_sha256":hashlib.sha256(facts).hexdigest()}),flush=True)
                count += 1
        for unit in ("../bad", "a//b", "a:b"):
            p = subprocess.run([*command, "--index-cfg-v1", str(path), unit],capture_output=True,timeout=60)
            require(p.returncode > 0 and not p.stdout, "invalid unit emitted evidence")
        path.write_text("fnc main(): int { return missing; }",encoding="utf-8")
        p = subprocess.run([*command, "--index-cfg-v1", str(path), "logical"],capture_output=True,timeout=60)
        require(p.returncode > 0 and not p.stdout, "invalid source emitted evidence")
    require(count == len(fixtures)*2,"missing fixture")
    print("SHARED_CFG_PASS producer=%s cases=%d deterministic_replays=%d negative_controls=4"%(producer,count,count))

if __name__ == "__main__":
    main()
