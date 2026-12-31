"""Run the ordinary LLVM Pair subset. No formatter or ownership certification."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile


def run(compiler, source, flags, rejection, swapped):
    result = subprocess.run([compiler, *flags, str(source)], capture_output=True,
                            text=True, timeout=15)
    if rejection:
        valid = (result.returncode == 1 and not result.stdout and
                 rejection in result.stderr)
    elif flags == ["--check"]:
        valid = result.returncode == 0 and not result.stdout
    else:
        body = result.stdout.partition("define i64 @atto_pair_probe(")[2]
        first = "i64 %ux, i64 %uy, i64 %x, i64 %y" if swapped else "i64 %x, i64 %y"
        valid = (result.returncode == 0 and body.startswith(first) and
                 "ret i64 %x\n" in body.split("}", 1)[0])
    if not valid:
        raise SystemExit(f"{source.name} {flags} exit={result.returncode} "
                         f"stderr={result.stderr[:500]} stdout={result.stdout[:500]}")


def check_layouts(compiler, folder, cases, passed):
    # The resource names below are opaque to the closed two-word grammar.
    # Their rejection does not establish resource-aware ownership analysis.
    fields = {
        "u64": ("u64", None),
        "pointer": ("Pointer<u64>", "native Pointer<T> full-AOT lowering unsupported"),
        "actor_handle": ("ActorRef", "E_BYVAL_LAYOUT"),
        "drop_owner": ("DropOwner", "E_BYVAL_LAYOUT"),
        "interior_mutable": ("InteriorMutable", "E_BYVAL_LAYOUT"),
    }
    for number in range(106, 131):
        row = cases[f"BV-{number:03}"]
        depth, index = divmod(number - 106, 5)
        field = list(fields)[index]
        inner, diagnostic = fields[field]
        if (row["group"] != "layout" or row["input"] != {"depth": depth, "field": field}
                or row["expect"] != ("reject" if diagnostic else "eligible")):
            raise SystemExit(f"{row['id']}: unexpected layout row")
        declarations = []
        for level in range(depth):
            declarations.append(f"define struct Cell{level} as {inner} item; end")
            inner = f"Cell{level}"
        declarations.append(f"define struct Point as {inner} x; u64 y; end")
        declarations.append("fnc probe(byval Point p): u64 { return p.x" + ".item" * depth + "; }")
        source = folder / (row["id"] + ".atto")
        source.write_text("\n".join(declarations) + "\n", encoding="utf-8")
        for flags in (["--check"], ["--target=x86_64-unknown-linux-gnu"]):
            run(compiler, source, flags, diagnostic, False)
        passed(row["id"], "layout admission only" if diagnostic else "nested projection")


def check_unsupported_targets(compiler, folder, cases, prefix, passed):
    # The CLI rejects these targets before ABI classification. Confirm that
    # the same signature first passes the frontend without a target.
    for number in range(141, 161):
        row = cases[f"BV-{number:03}"]
        target, triple = (("ms64", "x86_64-pc-windows-msvc") if number < 151
                          else ("unknown", "unknown-unknown-unknown"))
        count = (number - 141) % 10
        if (row["group"] != "abi" or row["input"] != {"target": target, "before": count}
                or row["expect"] != "reject"):
            raise SystemExit(f"{row['id']}: unexpected target row")
        leading = "".join(f"u64 a{i}, " for i in range(count))
        source = folder / (row["id"] + ".atto")
        source.write_text(prefix + f"fnc probe({leading}byval Point p): u64 {{ return p.x; }}\n",
                          encoding="utf-8")
        run(compiler, source, ["--check"], None, False)
        result = subprocess.run([compiler, "--target=" + triple, str(source)],
                                capture_output=True, text=True, timeout=15)
        if (result.returncode != 2 or result.stdout or result.stderr.strip() not in
                ("unknown target triple: " + triple,
                 "target has no certified IR/ABI lowering: " + triple)):
            raise SystemExit(f"{row['id']}: unexpected target admission {result.stderr[:300]}")
        passed(row["id"], "target admission only")


def check_native(compiler, folder, cases, passed):
    # Use the same object and peer per optimization level. Separate translation
    # units prevent the C frontend from bypassing the external ABI boundary.
    source = folder / "opt.atto"
    source.write_text("""define struct Point as u64 x; u64 y; end
fnc fixed(byval Point p): u64 { return p.x; }
fnc copy_read(byval Point p): u64 { return fixed(copy! p); }
fnc unused_rebind(rebind byval Point p): u64 { return p.x; }
fnc choose(u64 flag, rebind byval Point p, byval Point q): u64 {
    if flag eq 1 do set p <- q; fi
    return p.x;
}
""", encoding="utf-8")
    ir = folder / "opt.ll"
    with ir.open("wb") as out:
        subprocess.run([compiler, "--target=x86_64-unknown-linux-gnu", str(source)],
                       stdout=out, check=True, timeout=15)
    # Count the internal forwarding edge as well as the C source evaluation.
    body = ir.read_text().partition("define i64 @atto_pair_copy_read(")[2].partition("}")[0]
    if body.count("call ") != 1 or "call i64 @atto_pair_fixed(i64 %x, i64 %y)" not in body:
        raise SystemExit("copy_read must forward one scalarized read without runtime services")
    peer = folder / "peer.c"
    peer.write_text("""#include <stdint.h>
#include <inttypes.h>
#include <stdio.h>
typedef uint64_t U;
typedef struct { U x, y; } Point;
extern U atto_pair_fixed(Point);
extern U atto_pair_copy_read(Point);
extern U atto_pair_unused_rebind(Point);
extern U atto_pair_choose(U, Point, Point);
static volatile unsigned evaluations;
static Point evaluate(Point p) { ++evaluations; return p; }
int main(void) {
    Point p = {4, 9}, q = {17, 23};
    for (int i = 0; i < 5; i++) {
        evaluations = 0;
        U result;
        if (i == 0) result = atto_pair_fixed(evaluate(p));
        else if (i == 1) result = atto_pair_unused_rebind(evaluate(p));
        else if (i == 4) result = atto_pair_copy_read(evaluate(p));
        else result = atto_pair_choose(i == 2 ? UINT64_C(4294967297) : 1, evaluate(p), q);
        if (p.y != 9 || q.x != 17 || q.y != 23) return 1;
        printf("%" PRIu64 " %" PRIu64 " %u\\n", result, p.x, evaluations);
    }
    return 0;
}
""", encoding="utf-8")
    for level in range(4):
        binary = folder / f"peer{level}"
        subprocess.run(["clang", "-fno-lto", f"-O{level}", str(ir), str(peer), "-o", str(binary)],
                       check=True, timeout=45)
        result = subprocess.run([str(binary)], check=True, capture_output=True, text=True, timeout=15)
        lines = result.stdout.splitlines()
        if len(lines) != 5 or result.stderr:
            raise SystemExit(f"O{level}: unexpected C peer output")
        for index, op in enumerate(("fixed", "unused_rebind", "conditional_false", "conditional_true", "copy_read")):
            row = cases[f"BV-{181 + level * 5 + index:03}"]
            expected = row["expect"]
            if (row["group"] != "optimization" or row["input"] != {"opt": level, "op": op}
                    or lines[index] != f"{expected['result']} {expected['original']} {expected['evaluations']}"):
                raise SystemExit(f"{row['id']}: unexpected native observation {lines[index]!r}")
            passed(row["id"], f"native O{level}, C caller")


def check_live_loans(compiler, folder, cases, passed):
    # The second argument is evaluated while the first read is still live.
    # Rejection here proves the closed profile's access ceiling, not general
    # borrow-checker behavior for a callee with a writable second formal.
    formals = ("Point q", "rebind Point q", "byval Point q",
               "rebind byval Point q", "byval borrow! Point q")
    probes = {
        0: ("later_read", "p", "allow"),
        1: ("later_write", "mut p", "reject"),
        2: ("later_take", "take! p", "reject"),
        5: ("reuse_after_return", "borrow! p", "allow"),
    }
    for group, formal in enumerate(formals):
        for index, (operation, argument, expected) in probes.items():
            row = cases[f"BV-{76 + group * 6 + index:03}"]
            if (row["group"] != "loan" or row["expect"] != expected or
                    row["input"] != {"formal": formal, "op": operation}):
                raise SystemExit(f"{row['id']}: unexpected loan case")
            source = folder / (row["id"] + ".atto")
            reuse = operation == "reuse_after_return"
            tail = " + p.y" if reuse else ""
            source.write_text("define struct Point as u64 x; u64 y; end\n"
                              f"fnc read({formal}, Point other): u64 {{ return q.x; }}\n"
                              "fnc probe(byval Point p): u64 { "
                              f"return read(p, {argument}){tail}; }}\n", encoding="utf-8")
            ir = folder / (row["id"] + ".ll")
            for flags in (["--check"], ["--target=x86_64-unknown-linux-gnu"]):
                result = subprocess.run([compiler, *flags, str(source)], capture_output=True,
                                        text=True, timeout=15)
                if expected == "reject":
                    valid = (result.returncode == 1 and not result.stdout and
                             "E_BYVAL_ORIGIN: expected live read loan for second argument"
                             in result.stderr)
                elif flags == ["--check"]:
                    valid = result.returncode == 0 and not result.stdout
                else:
                    body = result.stdout.partition("define i64 @atto_pair_probe(")[2]
                    call = "call i64 @atto_pair_read(i64 %x, i64 %y, i64 %x, i64 %y)"
                    valid = result.returncode == 0 and body.count(call) == 1
                    ir.write_text(result.stdout, encoding="utf-8")
                if not valid:
                    raise SystemExit(f"{row['id']} {flags}: {result.stderr[:400]}")
            if expected == "reject":
                passed(row["id"], "second argument access rejection")
                continue
            peer = folder / "loan.c"
            peer.write_text("#include <stdint.h>\n"
                            "typedef struct { uint64_t x,y; } Point;\n"
                            "extern uint64_t atto_pair_probe(Point);\n"
                            "int main(void) { Point p={4,9}; "
                            f"return atto_pair_probe(p)!={13 if reuse else 4}"
                            " || p.x!=4 || p.y!=9; }\n", encoding="utf-8")
            for level in (0, 2):
                binary = folder / f"{row['id']}-O{level}"
                subprocess.run(["clang", "-fno-lto", f"-O{level}", str(ir), str(peer),
                                "-o", str(binary)], check=True, timeout=45)
                subprocess.run([str(binary)], check=True, timeout=15)
            passed(row["id"], "same-root read loan, native O0/O2")


def main(compiler):
    registry = Path(__file__).resolve().parents[1] / "byval-direct-v1.json"
    data = json.loads(registry.read_text(encoding="utf-8"))
    cases = {row["id"]: row for row in data["cases"]}
    if data["profile"] != "byval-direct-v1" or len(cases) != len(data["cases"]):
        raise SystemExit("wrong profile or duplicate case")
    # A valid anchor keeps even malformed declarations on the direct path.
    prefix = ("define struct Point as u64 x; u64 y; end\n"
              "fnc anchor(byval Point a): u64 { return a.x; }\n")
    selected = [*range(1, 11), 21, 22, 23, 31, 32, 33, 41, 42, 43]
    completed = set()

    def passed(case_id, detail):
        if case_id in completed:
            raise SystemExit(f"duplicate execution of {case_id}")
        completed.add(case_id)
        print(case_id, "PASS", detail)

    with tempfile.TemporaryDirectory() as folder:
        for number in selected:
            row = cases[f"BV-{number:03}"]
            formal = row["input"]["formal"]
            root = formal.split()[-1]
            rejection = None
            statement = ""
            if number <= 10:
                if row["group"] != "formal" or row["input"]["kind"] != "function":
                    raise SystemExit("unexpected formal case")
                if row["expect"] == "reject":
                    rejection = "E_BYVAL_MODE"
                elif row["expect"] != "accept_roundtrip":
                    raise SystemExit("unknown formal expectation")
            else:
                if row["group"] != "access" or row["expect"] not in ("allow", "reject"):
                    raise SystemExit("unexpected access case")
                op = row["input"]["op"]
                formal += ", byval Point next"
                statement = {"read": "", "replace": "set p <- next; ",
                             "write_field": "set p.x = 5; "}[op]
                if row["expect"] == "reject":
                    rejection = {"replace": "E_BYVAL_FIXED",
                                 "write_field": "E_BYVAL_ACCESS"}[op]
            source = Path(folder) / (row["id"] + ".atto")
            source.write_text(prefix + f"fnc probe({formal}): u64 {{ "
                              f"{statement}return {root}.x; }}\n", encoding="utf-8")
            for flags in (["--check"], ["--target=x86_64-unknown-linux-gnu"]):
                run(compiler, source, flags, rejection, statement == "set p <- next; ")
            passed(row["id"], "check+IR only")
        # Test calls through a read loan. The callee cannot upgrade the
        # caller's authority, even when its own binding is reassignable.
        for start in (46, 58, 70):
            for number in range(start, start + 6):
                row = cases[f"BV-{number:03}"]
                if row["group"] != "argument" or row["expect"] not in ("reject", "loan"):
                    raise SystemExit("unexpected argument case")
                source = Path(folder) / (row["id"] + ".atto")
                formal, arg = row["input"]["formal"], row["input"]["arg"]
                source.write_text(prefix + f"fnc read({formal}): u64 {{ return q.x; }}\n"
                                  f"fnc probe(byval Point p): u64 {{ return read({arg}); }}\n",
                                  encoding="utf-8")
                for flags in (["--check"], ["--target=x86_64-unknown-linux-gnu"]):
                    result = subprocess.run([compiler, *flags, str(source)], capture_output=True,
                                            text=True, timeout=15)
                    if row["expect"] == "reject":
                        valid = (result.returncode == 1 and not result.stdout and
                                 "E_BYVAL_ORIGIN" in result.stderr)
                    elif flags == ["--check"]:
                        valid = result.returncode == 0 and not result.stdout
                    else:
                        body = result.stdout.partition("define i64 @atto_pair_probe(")[2]
                        valid = (result.returncode == 0 and
                                 body.count("call i64 @atto_pair_read(i64 %x, i64 %y)") == 1 and
                                 "ret i64 %result" in body)
                    if not valid:
                        raise SystemExit(f"{row['id']} {flags}: {result.stderr[:300]}")
                passed(row["id"], "read-loan call")
        for number in range(131, 141):
            row = cases[f"BV-{number:03}"]
            count = row["input"]["before"]
            if (row["group"] != "abi" or row["input"]["target"] != "sysv64" or
                    count != number - 131 or row["expect"] not in ("registers", "stack")):
                raise SystemExit("unexpected ABI case")
            leading = "".join(f"u64 a{i}, " for i in range(count))
            source = Path(folder) / (row["id"] + ".atto")
            source.write_text(prefix + f"fnc probe({leading}byval Point p): u64 {{ return p.x; }}\n",
                              encoding="utf-8")
            result = subprocess.run([compiler, "--target=x86_64-unknown-linux-gnu", str(source)],
                                    check=True, capture_output=True, text=True, timeout=15)
            args = "".join(f"i64 %a{i}, " for i in range(count))
            args += ("i64 %x, i64 %y" if row["expect"] == "registers"
                     else "ptr byval(%Pair) align 8 %p")
            if result.stdout.count(f"define i64 @atto_pair_probe({args}) {{") != 1:
                raise SystemExit(f"{row['id']}: wrong ABI form")
            passed(row["id"], "IR placement only")
        check_layouts(compiler, Path(folder), cases, passed)
        check_unsupported_targets(compiler, Path(folder), cases, prefix, passed)
        check_live_loans(compiler, Path(folder), cases, passed)
        check_native(compiler, Path(folder), cases, passed)
    required = set(selected) | set(range(106, 161))
    for start in (46, 58, 70):
        required.update(range(start, start + 6))
    for start in (76, 82, 88, 94, 100):
        required.update(start + offset for offset in (0, 1, 2, 5))
    for start in (181, 186, 191, 196):
        required.update(range(start, start + 5))
    expected_ids = {f"BV-{number:03}" for number in required}
    if completed != expected_ids or len(completed) != 132:
        raise SystemExit(f"unexpected execution set: {sorted(completed ^ expected_ids)}")
    print(f"{len(completed)} LLVM Pair probes including 10 native loan and 20 optimization cases. "
          "Resource semantics, unsupported ABI classification and formatter remain unverified.")


if __name__ == "__main__":
    main(sys.argv[1])
