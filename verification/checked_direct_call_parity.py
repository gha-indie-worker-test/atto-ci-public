"""Scoped direct-call parity: checked local calls, not complete dependencies.
Run without arguments for the finite projection model, or with compiler paths
to exercise actual public .NET and Cranelift producers.
"""
import argparse
import hashlib
import itertools
import json
import pathlib
import subprocess
import tempfile
from checked_pair_inventory import qualify_inventory
from checked_json_depth import check_container_depth


def need(ok, message):
    if not ok:
        raise ValueError(message)


def unique(pairs):
    result = {}
    for k, v in pairs:
        need(k not in result, "duplicate JSON member")
        result[k] = v
    return result


def nonfinite(value):
    raise ValueError(value)


def decode(raw):
    need(len(raw) <= 16 * 1024 * 1024, "JSON byte budget")
    decoded = raw.decode("utf-8", errors="strict")
    check_container_depth(decoded)
    doc = json.loads(decoded,
                     object_pairs_hook=unique, parse_constant=nonfinite,
                     parse_float=nonfinite)
    # json.loads accepts escaped lone UTF-16 surrogates. Validate all decoded
    # string keys and values, including fields outside the graph projection.
    pending = [doc]
    while pending:
        value = pending.pop()
        if type(value) is str:
            value.encode("utf-8", errors="strict")
        elif type(value) is list:
            pending.extend(value)
        elif type(value) is dict:
            pending.extend(value.keys())
            pending.extend(value.values())
    return doc


def decoder_model():
    cases = rejected = accepted = 0
    # Every escaped UTF-16 code unit in both key and value positions.
    for code in range(65536):
        escaped = ("\\u%04x" % code).encode("ascii")
        for raw in (b'{"' + escaped + b'":0}', b'{"x":"' + escaped + b'"}'):
            invalid = 0xD800 <= code <= 0xDFFF
            try:
                decode(raw)
            except ValueError:
                need(invalid, "valid scalar rejected")
                rejected += 1
            else:
                need(not invalid, "lone surrogate accepted")
                accepted += 1
            cases += 1
    for raw in (b'{"x":"\\ud800\\udc00"}', b'{"\\udbff\\udfff":0}',
                b'{"x":[0,-1,18446744073709551615,true,null]}'):
        decode(raw)
        accepted += 1
        cases += 1
    for raw in (b'{"x":1,"x":2}', b'{"x":1,"\\u0078":2}',
                b'{"x":NaN}', b'{"x":Infinity}', b'{"x":-Infinity}',
                b'{"x":1e999}', b'{"x":0.0}', b'{"x":1e0}',
                b'{"x":["\\ud800"]}', b'{"x":"\xff"}',
                b' ' * (16 * 1024 * 1024 + 1)):
        try:
            decode(raw)
        except ValueError:
            rejected += 1
        else:
            raise AssertionError("invalid JSON accepted")
        cases += 1
    need((cases, accepted, rejected) == (131086, 126979, 4107),
         "incomplete strict decoder model")
    print(f"CALL_GRAPH_JSON cases={cases} accepted={accepted} rejected={rejected}", flush=True)


def identity(doc, source, unit, producer, schema):
    need(type(doc) is dict and doc.get("schema") == schema, "schema")
    need(doc.get("producer") == producer, "producer")
    need(doc.get("unit") == unit, "unit")
    need(doc.get("source_sha256") == hashlib.sha256(source).hexdigest(), "digest")


def key(name, arity):
    import re
    need(type(name) is str and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,127}", name) is not None, "name")
    need(type(arity) is int and 0 <= arity <= 1024, "arity")
    return f"{name}/{arity}"


def canonical(declarations, edges):
    need(type(declarations) is list and len(declarations) > 0, "declarations")
    need(all(type(d) is str and d.count("/") == 1 and
             d.split("/")[1].isascii() and d.split("/")[1].isdigit() and
             len(d.split("/")[1]) <= 4 and
             key(d.split("/")[0], int(d.split("/")[1])) == d for d in declarations), "declaration key")
    names = set(declarations)
    need(len(names) == len(declarations) and "main/0" in names, "duplicate/missing declaration")
    need(type(edges) is list, "edge list")
    result = set()
    for edge in edges:
        need(type(edge) is list and len(edge) == 2 and all(type(x) is str and x in names for x in edge), "edge identity")
        need(tuple(edge) not in result, "duplicate edge")
        result.add(tuple(edge))
    return tuple(sorted(names)), tuple(sorted(result))


def cranelift(doc, source, unit, producer="atto-source.cranelift"):
    identity(doc, source, unit, producer, "atto-index-checked-direct-calls-v1")
    need(doc.get("dependency_complete") is False, "scope must remain incomplete")
    return canonical(doc["declarations"], doc["direct_calls"])


def net(doc, source, unit, producer="atto-source.net"):
    identity(doc, source, unit, producer, "atto-index-scalar-cfg-v1")
    need(doc.get("scope") == "normal-flow-scalar-ssa", "scope")
    functions = doc["functions"]
    names = {}
    for f in functions:
        need(type(f["params"]) is list and f["name"] not in names, "function identity")
        names[f["name"]] = key(f["name"], len(f["params"]))
    edges = set()
    for f in functions:
        for b in f["blocks"]:
            for op in b["ops"]:
                if op["op"] == "Call":
                    target = op["target"]
                    need(target in names and type(op["args"]) is list and
                         len(op["args"]) == int(names[target].split("/")[1]), "call target/arity")
                    edges.add((names[f["name"]], names[target]))
    return canonical(list(names.values()), [list(e) for e in sorted(edges)])


def bundle(doc, source, unit, producer):
    need(doc["schema"] == "atto-index-dependency-evidence-v1" and
         doc["unit"] == unit and doc["source_sha256"] == hashlib.sha256(source).hexdigest() and
         doc["dependency_complete"] is False, "bundle identity")
    raw = doc["facts_jsonl"].encode("utf-8", errors="strict")
    need(len(raw) <= 16 * 1024 * 1024 and hashlib.sha256(raw).hexdigest() == doc["facts_sha256"], "embedded fact digest")
    rows = [decode(line) for line in raw.splitlines()]
    need(bool(rows), "empty fact stream")
    h = rows[0]
    need(h["kind"] == "unit" and h["schema"] == "atto-index-facts-v1" and
         h["compiler"] == producer and h["unit"] == unit and
         h["source_sha256"] == hashlib.sha256(source).hexdigest() and
         h["outcome"] == "accepted" and h.get("diagnostic") is None, "fact identity")
    need(all(r["kind"] != "unit" for r in rows[1:]), "duplicate unit")
    funcs = [r for r in rows[1:] if r["kind"] == "function"]
    need(all(r["owner"] == "top" and r["coverage"] == "full" and not r["gaps"] and
             r.get("rejected") is None and key(r["qname"], r["arity"]) == r["id"] for r in funcs), "non-full function profile")
    nodes = [r["id"] for r in funcs]
    calls = [r for r in rows[1:] if r["kind"] == "call"]
    need(all(r["certainty"] == "EXACT" and r["call_kind"] == "call" and
             r["fn"] in nodes and r["callee"] in nodes for r in calls), "unresolved fact call")
    graph = canonical(nodes, [list(e) for e in sorted(set((r["fn"], r["callee"]) for r in calls))])
    need(canonical(doc["declarations"], doc["direct_calls"]) == graph, "bundle disagrees with facts")
    return graph


def model():
    nodes = ["main/0", "a/1", "b/1"]
    pairs = list(itertools.product(nodes, repeat=2))
    cases = mutations = 0
    for mask in range(1 << len(pairs)):
        edges = [list(e) for i, e in enumerate(pairs) if mask & (1 << i)]
        expected = (tuple(sorted(nodes)), tuple(sorted(tuple(e) for e in edges)))
        need(canonical(nodes, edges) == expected, "projection mismatch")
        need(canonical(nodes[::-1], edges[::-1]) == expected, "order dependence")
        cases += 1
        if edges:
            need(canonical(nodes, edges[1:]) != expected, "omission not detected")
            try:
                canonical(nodes, edges + [edges[0]])
            except ValueError:
                pass
            else:
                raise AssertionError("duplicate admitted")
            mutations += 2
    print(f"CALL_GRAPH_MODEL graphs={cases} mutation_controls={mutations}", flush=True)


def run(argv):
    p = subprocess.run(argv, stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
    need(p.returncode == 0 and len(p.stdout) <= 16 * 1024 * 1024,
         f"compiler failure: {p.returncode}: {p.stderr[:2000]!r}")
    return p.stdout


def actual(net_dll, cranelift_exe, rust_exe=None, java_cp=None, java_exe=None, llvm_exe=None, js_cli=None):
    fixtures = [
        ("chain", "fnc increment(int x): int { return x + 1; } fnc twice(int x): int { return x + x; } fnc main(): int { return twice(increment(10)); }",
         ["increment/1", "twice/1", "main/0"], [["main/0", "increment/1"], ["main/0", "twice/1"]]),
        ("order", "fnc choose(int a, int b): int { return a - b; } fnc main(): int { return choose(42, 21); }",
         ["choose/2", "main/0"], [["main/0", "choose/2"]]),
        ("dormant", "fnc twice(int x): int { return x + x; } fnc dormant(int x): int { return twice(x); } fnc main(): int { return twice(3) + twice(4); }",
         ["dormant/1", "twice/1", "main/0"], [["dormant/1", "twice/1"], ["main/0", "twice/1"]]),
        ("isolated", "fnc main(): int { return 42; }", ["main/0"], []),
    ]
    four = rust_exe is not None
    six = llvm_exe is not None
    need(bool(llvm_exe) == bool(js_cli) and (not six or four), "six requires four existing producers plus LLVM and JS")
    projections = 0
    pair_count = 0
    with tempfile.TemporaryDirectory() as tmp:
        for name, source, declarations, edges in fixtures:
            data = source.encode("utf-8")
            path = pathlib.Path(tmp) / (name + ".atto")
            path.write_bytes(data)
            unit = "logical/日本😀/" + name
            a = run(["dotnet", net_dll, "--index-cfg-v1", str(path), unit])
            b = run([cranelift_exe, "--index-call-graph-v1", str(path), unit])
            expected = canonical(declarations, edges)
            need(net(decode(a), data, unit) == expected, "NET mismatch " + name)
            need(cranelift(decode(b), data, unit) == expected, "Cranelift mismatch " + name)
            graphs = {"net": net(decode(a), data, unit), "cranelift": cranelift(decode(b), data, unit)}
            receipts = {"net": hashlib.sha256(a).hexdigest(), "cranelift": hashlib.sha256(b).hexdigest()}
            if four:
                out = pathlib.Path(tmp) / (name + ".json")
                run([rust_exe, "--check", str(path), "--index", str(out), "--index-unit", unit, "--index-dependency-evidence"])
                c = out.read_bytes()
                d = run([java_exe, "-cp", java_cp, "dev.oreslang.launcher.OresMain", "--index-dependency-evidence-v1", str(path), unit])
                graphs["rs"] = bundle(decode(c), data, unit, "atto-source.rs")
                graphs["java"] = bundle(decode(d), data, unit, "atto-source.java")
                receipts.update(rs=hashlib.sha256(c).hexdigest(), java=hashlib.sha256(d).hexdigest())
            if six:
                e = run([llvm_exe, "--index-cfg-v1", str(path), unit])
                j = run(["node", js_cli, "--index-call-graph-v1", str(path), unit])
                graphs["llvm"] = net(decode(e), data, unit, "atto-source.llvm")
                graphs["js"] = cranelift(decode(j), data, unit, "atto-source.js")
                receipts.update(llvm=hashlib.sha256(e).hexdigest(), js=hashlib.sha256(j).hexdigest())
            profile = 6 if six else 4 if four else 2
            pairs = qualify_inventory(profile, expected, graphs, receipts)
            pair_count += len(pairs)
            projections += len(graphs)
            need(path.read_bytes() == data, "source changed")
            print("CALL_GRAPH_PASS", name, json.dumps(receipts, sort_keys=True), flush=True)
        # Explicitly observe the non-common forward-reference profile. It is
        # not part of the positive parity inventory or a normative rejection rule.
        forward = "fnc dormant(int x): int { return twice(x); } fnc twice(int x): int { return x + x; } fnc main(): int { return twice(3) + twice(4); }"
        data = forward.encode("utf-8")
        path = pathlib.Path(tmp) / "forward.atto"
        path.write_bytes(data)
        unit = "logical/forward"
        expected = canonical(["dormant/1", "main/0", "twice/1"], [["dormant/1", "twice/1"], ["main/0", "twice/1"]])
        b = run([cranelift_exe, "--index-call-graph-v1", str(path), unit])
        need(cranelift(decode(b), data, unit) == expected, "Cranelift forward reference")
        a = subprocess.run(["dotnet", net_dll, "--index-cfg-v1", str(path), unit],
                           stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
        if a.returncode == 0:
            need(net(decode(a.stdout), data, unit) == expected, "NET forward reference mismatch")
            print("FORWARD_REFERENCE_PROFILE net=accepted cranelift=accepted", flush=True)
        else:
            need(not a.stdout and b"forward typed helper call" in a.stderr, "unexpected NET failure")
            print("FORWARD_REFERENCE_PROFILE net=unsupported cranelift=accepted", flush=True)
    count = 6 if six else 4 if four else 2
    need(projections == len(fixtures) * count and pair_count == len(fixtures) * count * (count - 1) // 2, "incomplete parity")
    print(f"CALL_GRAPH_LEDGER fixtures={len(fixtures)} producer_projections={projections} pairs={pair_count} dependency_complete=false", flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--net")
    p.add_argument("--cranelift")
    p.add_argument("--rust")
    p.add_argument("--java-cp")
    p.add_argument("--java-exe", default="java")
    p.add_argument("--llvm")
    p.add_argument("--js-cli")
    args = p.parse_args()
    decoder_model()
    model()
    if any((args.net, args.cranelift, args.rust, args.java_cp, args.llvm, args.js_cli)):
        need(args.net and args.cranelift, "NET and Cranelift required")
        need(bool(args.rust) == bool(args.java_cp), "Rust and Java must be supplied together")
        need(bool(args.llvm) == bool(args.js_cli) and (not args.llvm or args.rust), "LLVM and JS require the four-producer profile")
        actual(str(pathlib.Path(args.net).resolve()), str(pathlib.Path(args.cranelift).resolve()),
               str(pathlib.Path(args.rust).resolve()) if args.rust else None, args.java_cp, args.java_exe,
               str(pathlib.Path(args.llvm).resolve()) if args.llvm else None,
               str(pathlib.Path(args.js_cli).resolve()) if args.js_cli else None)
